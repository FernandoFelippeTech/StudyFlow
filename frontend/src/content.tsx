import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { Link } from 'react-router-dom'
import { FileText } from 'lucide-react'
import { params, useData, type Segment, type Source } from './api'

export function Markdown({ body }: { body: string }) {
  return <div className="markdown"><ReactMarkdown remarkPlugins={[remarkGfm]} skipHtml components={{
    img: ({ alt, src }) => src && /^\/api\/materials\/\d+\/original$/.test(src)
      ? <img className="original-image" loading="lazy" src={src} alt={alt ?? ''} />
      : <span>{alt || 'Imagem'}</span>,
    a: ({ href, children }) => {
      if (!href || !/^(https?:\/\/|#)/i.test(href)) return <span>{children}</span>
      return <a href={href} target={href.startsWith('#') ? undefined : '_blank'} rel="noopener noreferrer">{children}</a>
    },
  }}>{body}</ReactMarkdown></div>
}

export function SourceLink({ source }: { source: Source }) {
  return <Link className="text-link" to={'/biblioteca' + params({ item: source.material_id, segmento: source.segment_id })}><FileText size={14} />{source.material} · {source.locator}</Link>
}

export function SavedSource({ id }: { id: number }) {
  const { data } = useData<Segment>('/segments/' + id)
  return data && <SourceLink source={{ material: data.material || 'Material', material_id: data.material_id, locator: data.locator, page: data.page, segment_id: data.id }} />
}
