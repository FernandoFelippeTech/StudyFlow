from io import BytesIO

import pytest
from PIL import Image
from pypdf import PdfWriter

from app import documents


def test_pdf_page_is_rendered_before_optional_ocr(tmp_path, monkeypatch):
    pytest.importorskip("pypdfium2")
    path = tmp_path / "digitalizado.pdf"
    document = PdfWriter()
    document.add_blank_page(width=80, height=160)
    document.write(path)
    monkeypatch.setattr(documents.shutil, "which", lambda _: "tesseract")

    def read_png(content):
        with Image.open(BytesIO(content)) as image:
            assert image.format == "PNG"
            assert image.size == (200, 400)
        return "Texto reconhecido"

    monkeypatch.setattr(documents, "ocr", read_png)
    assert documents.extract(path, ".pdf") == [("Página 1", 1, "Texto reconhecido")]
