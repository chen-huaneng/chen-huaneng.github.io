import { useEffect, useRef, type ReactNode } from 'react'
import { ImageOff, X } from 'lucide-react'
import type { Collection } from './shared'

export function asset(section: Collection | 'photos', file: string, large = false, version?: number) {
  if (section !== 'photos' && /^https:\/\//i.test(file)) return file
  const local = file.replace(new RegExp(`^/${section}/`), '')
  return `studio://asset/${section}?file=${encodeURIComponent(local)}${large ? '&large' : ''}${version ? `&v=${version}` : ''}`
}

export function Picture({ src, label = '', eager = false }: { src?: string; label?: string; eager?: boolean }) {
  return <span className="picture">
    <ImageOff aria-hidden="true" size={22} />
    {src && <img key={src} src={src} alt={label} loading={eager ? 'eager' : 'lazy'} onError={event => { event.currentTarget.hidden = true }} />}
  </span>
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>
}

export function Modal({ title, children, close, wide = false }: { title: string; children: ReactNode; close: () => void; wide?: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    dialog.current?.showModal()
  }, [])
  return <dialog ref={dialog} className={wide ? 'dialog wide' : 'dialog'} aria-label={title} onCancel={event => { event.preventDefault(); close() }}>
    <header><h2>{title}</h2><button className="icon-button" aria-label="关闭" onClick={close}><X size={20} /></button></header>
    {children}
  </dialog>
}

export function errorText(error: unknown) {
  return (error instanceof Error ? error.message : String(error)).replace(/^Error invoking remote method '[^']+': Error: /, '')
}
