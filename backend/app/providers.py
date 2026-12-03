import base64
import hashlib
import hmac
import json
import re
import secrets
import sys
import time
from http.server import BaseHTTPRequestHandler, HTTPServer
from threading import RLock, Thread
from urllib.parse import parse_qs, urlencode, urlsplit

import httpx
import keyring
from fastapi import HTTPException
from keyring.errors import PasswordDeleteError

GEMINI_MODELS = ("gemini-3.5-flash-lite", "gemini-3.8-flash")
AUTH = "https://auth.openai.com"
RESOURCE = "https://api.openai.com/v1"
TOKEN_ENDPOINT = AUTH + "/api/accounts/oauth/token"
DIRECT_SCOPE = "chatgpt.tokens.use.direct"
SCOPES = "openid profile email offline_access resource.invoke " + DIRECT_SCOPE
REAUTH_CODES = {
    "invalid_grant", "invalid_refresh_token", "token_expired", "refresh_token_expired",
    "refresh_token_invalidated", "refresh_token_reused",
}
openai_lock = RLock()
pending_signins = {}


def vault():
    if sys.platform == "win32":
        from keyring.backends.Windows import WinVaultKeyring

        return WinVaultKeyring()
    return keyring.get_keyring()


def vault_read(service, name) -> str | None:
    try:
        value = vault().get_password(service, name)
    except Exception:
        raise HTTPException(503, "O cofre do sistema está indisponível.") from None
    if value is None or isinstance(value, str):
        return value
    raise HTTPException(503, "O cofre do sistema retornou uma credencial em formato inválido.")


def vault_write(service, name, value):
    try:
        vault().set_password(service, name, value)
    except Exception:
        raise HTTPException(503, "O cofre do sistema está indisponível.") from None


def vault_delete(service, name):
    try:
        vault().delete_password(service, name)
    except PasswordDeleteError:
        if vault_read(service, name) is not None:
            raise HTTPException(503, "O cofre não removeu a credencial.") from None
    except Exception:
        raise HTTPException(503, "O cofre do sistema está indisponível.") from None


def service_for(session):
    database = session.get_bind().url.database
    return "StudyFlow-" + hashlib.sha256(database.encode()).hexdigest()[:24]


def read_profile(service):
    index = vault_read(service, "chatgpt")
    if not index:
        return {}
    prefix, count = index.split(":")
    return json.loads("".join(vault_read(service, f"{prefix}-{i}") or "" for i in range(int(count))))


def write_profile(service, profile):
    # Credential Manager limits individual credential blobs. Publish the index last.
    value = json.dumps(profile, ensure_ascii=True)
    pieces = [value[start:start + 800] for start in range(0, len(value), 800)]
    old = vault_read(service, "chatgpt")
    prefix = secrets.token_hex(8)
    names = []
    try:
        for index, piece in enumerate(pieces):
            name = f"{prefix}-{index}"
            vault_write(service, name, piece)
            names.append(name)
        vault_write(service, "chatgpt", f"{prefix}:{len(pieces)}")
    except HTTPException:
        for name in names:
            vault_delete(service, name)
        raise
    if old:
        prefix, count = old.split(":")
        for index in range(int(count)):
            vault_delete(service, f"{prefix}-{index}")


def provider_error(status, code=None):
    if code == "subscription_sharing_user_not_eligible":
        return HTTPException(403, "O plano ou espaço selecionado não oferece uso do ChatGPT neste aplicativo.")
    if code == "subscription_sharing_usage_unavailable" or status >= 500:
        return HTTPException(503, "O provedor está indisponível. Tente novamente mais tarde.")
    if status == 429 or code == "subscription_sharing_usage_limit_exceeded":
        return HTTPException(429, "O limite de uso do provedor foi atingido.")
    if code == "subscription_sharing_unsupported_capability":
        return HTTPException(400, "O modelo do ChatGPT não aceita este formato. Selecione outro modelo da conta.")
    if code == "subscription_sharing_invalid_user":
        return HTTPException(401, "A conta conectada não pôde ser validada. Confira a conexão do ChatGPT.")
    if status in (400, 401, 403):
        return HTTPException(status, "O provedor recusou a solicitação. Confira a credencial e a permissão de uso.")
    return HTTPException(502, "O provedor não conseguiu processar a solicitação.")


def json_request(method, url, **kwargs):
    try:
        response = httpx.request(method, url, timeout=25, **kwargs)
        try:
            data = response.json()
        except ValueError:
            data = {}
        if not response.is_success:
            error = data.get("error") if isinstance(data, dict) else None
            code = error.get("code") if isinstance(error, dict) else error
            if code in REAUTH_CODES:
                raise HTTPException(401, "A sessão expirou. Entre com o ChatGPT novamente.")
            raise provider_error(response.status_code, code)
        if not isinstance(data, dict):
            raise ValueError
        return data
    except (httpx.RequestError, ValueError):
        raise HTTPException(502, "Falha de comunicação com o provedor.") from None


def gemini_infer(key, model, instructions, prompt, schema):
    if model not in GEMINI_MODELS:
        raise HTTPException(422, "Escolha um modelo Gemini disponível no nível gratuito.")
    data = json_request(
        "POST", f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
        headers={"x-goog-api-key": key},
        json={
            "systemInstruction": {"parts": [{"text": instructions}]},
            "contents": [{"role": "user", "parts": [{"text": prompt}]}],
            "generationConfig": {
                "responseMimeType": "application/json", "responseJsonSchema": schema, "maxOutputTokens": 8192,
            },
        },
    )
    try:
        candidate = data["candidates"][0]
        if candidate.get("finishReason") != "STOP":
            raise ValueError
        value = json.loads("".join(part["text"] for part in candidate["content"]["parts"] if not part.get("thought")))
        return value, data.get("usageMetadata", {})
    except (KeyError, IndexError, TypeError, ValueError):
        raise HTTPException(502, "O Gemini não retornou uma resposta válida e completa.") from None


def openai_token(service, connection_id):
    with openai_lock:
        profile = read_profile(service)
        if not profile.get("access_token") or profile.get("connection_id") != connection_id:
            raise HTTPException(409, "Conecte a conta do ChatGPT antes de continuar.")
        if DIRECT_SCOPE not in profile.get("scope", "").split():
            raise HTTPException(403, "Autorize o uso do plano do ChatGPT para continuar.")
        now = time.time()
        if profile["expires_at"] < now + 90 and profile.get("earliest_refresh_at", 0) <= now:
            try:
                data = json_request("POST", TOKEN_ENDPOINT, data={
                    "grant_type": "refresh_token", "client_id": profile["client_id"],
                    "refresh_token": profile["refresh_token"], "resource": RESOURCE,
                })
            except HTTPException as exc:
                if exc.status_code == 401:
                    write_profile(service, registration(profile))
                raise
            profile = session_profile(profile, data)
            write_profile(service, profile)
            if DIRECT_SCOPE not in profile["scope"].split():
                raise HTTPException(403, "Autorize o uso do plano do ChatGPT para continuar.")
        if profile["expires_at"] <= time.time():
            raise HTTPException(401, "A sessão expirou. Entre com o ChatGPT novamente.")
        return profile["access_token"]


def registration(profile):
    return {key: profile[key] for key in ("client_id", "subject") if key in profile}


def session_profile(profile, data):
    try:
        access_token = data["access_token"]
        refresh_token = data.get("refresh_token", profile.get("refresh_token"))
        scope = data.get("scope", profile.get("scope", ""))
        expires = int(data["expires_in"])
        if (not isinstance(access_token, str) or not access_token or not isinstance(scope, str)
                or (DIRECT_SCOPE in scope.split() and not refresh_token)
                or expires <= 0 or data["token_type"].lower() != "bearer"):
            raise ValueError
        return dict(profile, access_token=access_token, refresh_token=refresh_token, scope=scope,
                    expires_at=time.time() + expires, earliest_refresh_at=int(data.get("earliest_refresh_at") or 0))
    except (KeyError, TypeError, ValueError, AttributeError):
        raise HTTPException(502, "A OpenAI retornou uma sessão inválida.") from None


def list_openai_models(service, connection_id):
    token = openai_token(service, connection_id)
    data = json_request("GET", RESOURCE + "/models", headers={"Authorization": f"Bearer {token}"})
    return [
        {"slug": model["slug"], "display_name": model.get("display_name", model["slug"])}
        for model in data.get("models", [])
        if model.get("visibility") == "list" and model.get("slug")
    ]


def openai_infer(service, connection_id, model, instructions, prompt, schema):
    token = openai_token(service, connection_id)
    body = {
        "model": model, "instructions": instructions,
        "input": [{"role": "user", "content": prompt}],
        "store": False, "stream": True,
        "text": {"format": {"type": "json_schema", "name": "studyflow", "strict": True, "schema": schema}},
    }
    try:
        with httpx.stream("POST", RESOURCE + "/responses", timeout=90, json=body,
                          headers={"Authorization": f"Bearer {token}"}) as response:
            if not response.is_success:
                code = None
                try:
                    error = json.loads(response.read()).get("error") or {}
                    code = error.get("code")
                except (TypeError, ValueError, AttributeError):
                    pass
                raise provider_error(response.status_code, code)
            chunks = []
            size = 0
            for line in response.iter_lines():
                if not line.startswith("data:"):
                    continue
                if line[5:].strip() == "[DONE]":
                    break
                event = json.loads(line[5:])
                kind = event.get("type")
                if kind == "response.output_text.delta":
                    delta = event["delta"]
                    size += len(delta)
                    if size > 150_000:
                        break
                    chunks.append(delta)
                elif kind == "response.completed":
                    return json.loads("".join(chunks)), event["response"].get("usage") or {}
                elif kind in ("response.failed", "error"):
                    error = event.get("response", {}).get("error") or event
                    raise provider_error(502, error.get("code"))
                elif kind == "response.incomplete":
                    break
    except (httpx.RequestError, ValueError, KeyError, TypeError):
        raise HTTPException(502, "Falha de comunicação com o ChatGPT.") from None
    raise HTTPException(502, "O ChatGPT não retornou uma resposta válida e completa.")


def verify_identity(id_token, client_id, nonce):
    import jwt

    try:
        header = jwt.get_unverified_header(id_token)
        if header["alg"] != "RS256" or not isinstance(header["kid"], str) or not header["kid"]:
            raise ValueError
    except (jwt.PyJWTError, ValueError, TypeError, KeyError, AttributeError):
        raise HTTPException(403, "O ChatGPT não retornou um token de identidade verificável.") from None
    try:
        discovery = json_request("GET", AUTH + "/.well-known/openid-configuration")
        jwks_url = urlsplit(discovery["jwks_uri"])
        if (discovery.get("issuer") != AUTH or jwks_url.scheme != "https"
                or jwks_url.netloc != "auth.openai.com"):
            raise ValueError
        jwks = json_request("GET", jwks_url.geturl())
        key = jwt.PyJWKSet.from_dict(jwks)[header["kid"]].key
    except (HTTPException, jwt.PyJWTError, ValueError, TypeError, KeyError, AttributeError):
        raise HTTPException(503, "As chaves públicas de identidade do ChatGPT estão indisponíveis. "
                            "Inicie uma nova conexão em instantes.") from None
    try:
        claims = jwt.decode(id_token, key, algorithms=["RS256"], audience=client_id, issuer=AUTH, leeway=5,
                            options={"require": ["exp", "iat", "iss", "aud", "sub", "nonce"]})
        if (not claims["sub"] or claims.get("azp", client_id) != client_id
                or (isinstance(claims["aud"], list) and len(claims["aud"]) > 1 and claims.get("azp") != client_id)
                or not hmac.compare_digest(claims["nonce"].encode(), nonce.encode())):
            raise ValueError
        return claims
    except jwt.ImmatureSignatureError:
        raise HTTPException(403, "O token do ChatGPT tem um horário futuro. "
                            "Sincronize o relógio do Windows e inicie uma nova conexão.") from None
    except (jwt.PyJWTError, ValueError, TypeError, KeyError, AttributeError):
        raise HTTPException(403, "Não foi possível validar a identidade do ChatGPT.") from None


def start_openai_signin(service, host_id):
    state, nonce, verifier = (secrets.token_urlsafe(40) for _ in range(3))
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip("=")
    deadline = time.monotonic() + 300

    with openai_lock:
        current = read_profile(service)
        client_id = current.get("client_id", "dynamic_agent_client")
        pending_signins[service] = state

    class Callback(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def setup(self):
            self.request.settimeout(5)
            super().setup()

        def do_GET(self):
            parsed = urlsplit(self.path)
            if parsed.path != "/auth/callback":
                return self.send_error(404)
            query = {name: values[0] for name, values in parse_qs(parsed.query).items() if len(values) == 1}
            if not hmac.compare_digest(query.get("state", "").encode(), state.encode()):
                return self.send_error(403)
            if pending_signins.get(service) != state or time.monotonic() > deadline:
                return self.send_error(410)
            server.finished = True
            try:
                if query.get("error") or not query.get("code"):
                    raise HTTPException(403, "Autorização cancelada no ChatGPT.")
                issued = query.get("client_id", client_id)
                if not re.fullmatch(r"oaiapp_[a-zA-Z0-9_-]+", issued) or (
                    client_id != "dynamic_agent_client" and issued != client_id
                ):
                    raise HTTPException(403, "O registro OAuth retornado é inválido.")
                data = json_request("POST", TOKEN_ENDPOINT, data={
                    "grant_type": "authorization_code", "client_id": issued, "code": query["code"],
                    "code_verifier": verifier, "redirect_uri": redirect_uri, "resource": RESOURCE,
                })
                id_token = data.get("id_token", "")
                claims = verify_identity(id_token, issued, nonce)
                if current.get("subject") and current["subject"] != claims["sub"]:
                    raise HTTPException(403, "A conta retornada é diferente da conexão registrada.")
                profile = session_profile({
                    "client_id": issued, "subject": claims["sub"], "id_token": id_token,
                    "email": claims.get("email"), "connection_id": secrets.token_hex(16),
                }, data)
                with openai_lock:
                    if pending_signins.get(service) != state:
                        raise HTTPException(410, "A tentativa de conexão expirou.")
                    write_profile(service, profile)
                if DIRECT_SCOPE not in profile["scope"].split():
                    raise HTTPException(403, "Conta conectada. O uso do plano não foi autorizado.")
                message = "Conta conectada. Volte ao StudyFlow para atualizar os modelos."
            except HTTPException as exc:
                message = exc.detail
            content = message.encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "text/plain; charset=utf-8")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Referrer-Policy", "no-referrer")
            self.send_header("Content-Length", str(len(content)))
            self.end_headers()
            self.wfile.write(content)

    server = HTTPServer(("127.0.0.1", 0), Callback)
    server.timeout = 1
    server.finished = False
    redirect_uri = f"http://127.0.0.1:{server.server_port}/auth/callback"

    def listen():
        with server:
            while not server.finished and time.monotonic() < deadline and pending_signins.get(service) == state:
                server.handle_request()
        with openai_lock:
            if pending_signins.get(service) == state:
                pending_signins.pop(service)

    Thread(target=listen, daemon=True, name="studyflow-openai-callback").start()
    params = {
        "client_id": client_id, "ext_agent_host_id": host_id, "response_type": "code",
        "redirect_uri": redirect_uri, "scope": SCOPES, "resource": RESOURCE, "state": state,
        "nonce": nonce, "code_challenge_method": "S256", "code_challenge": challenge,
    }
    if client_id == "dynamic_agent_client":
        params["agent_name_hint"] = "StudyFlow"
    elif current.get("access_token") and DIRECT_SCOPE not in current.get("scope", "").split():
        params["prompt"] = "consent"
    return AUTH + "/api/accounts/authorize?" + urlencode(params)


def disconnect_openai(service):
    with openai_lock:
        pending_signins.pop(service, None)
        profile = read_profile(service)
        revoked = True
        if profile.get("refresh_token"):
            try:
                metadata = json_request("GET", AUTH + "/.well-known/openid-configuration")
                endpoint = metadata.get("revocation_endpoint", "")
                if urlsplit(endpoint).scheme != "https" or urlsplit(endpoint).netloc != "auth.openai.com":
                    raise ValueError
                response = httpx.post(endpoint, timeout=10, data={
                    "token": profile["refresh_token"], "token_type_hint": "refresh_token",
                    "client_id": profile["client_id"],
                })
                revoked = response.status_code == 200
            except (HTTPException, httpx.RequestError, ValueError):
                revoked = False
        if profile:
            write_profile(service, registration(profile))
        return revoked
