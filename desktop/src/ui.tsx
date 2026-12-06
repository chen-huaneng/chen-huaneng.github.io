import { useId, useLayoutEffect, useRef, type KeyboardEventHandler, type ReactNode } from 'react'
import { ChevronRight, ImageOff, Search, Terminal, X } from 'lucide-react'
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

export function OutputDetails({ title, children }: { title: string; children: ReactNode }) {
  return <details className="output-details">
    <summary><Terminal size={15} aria-hidden="true" />{title}<ChevronRight className="disclosure-chevron" size={15} aria-hidden="true" /></summary>
    <div>{children}</div>
  </details>
}

export function SearchField({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  const input = useRef<HTMLInputElement>(null)
  function clear() {
    onChange('')
    input.current?.focus()
  }
  return <div className="search" role="search">
    <Search size={16} aria-hidden="true" />
    <input ref={input} type="search" value={value} placeholder={label} aria-label={label} onChange={event => onChange(event.target.value)} onKeyDown={event => {
      if (event.key === 'Escape' && !event.nativeEvent.isComposing && value) { event.preventDefault(); clear() }
    }} />
    {value && <button type="button" className="search-clear" onClick={clear} aria-label="清除搜索" title="清除搜索"><X size={13} /></button>}
  </div>
}

export function Modal({ title, children, close, wide = false, busy = false, onKeyDown }: {
  title: string; children: ReactNode; close: () => void; wide?: boolean; busy?: boolean; onKeyDown?: KeyboardEventHandler<HTMLDialogElement>
}) {
  const titleId = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const element = dialog.current!
    element.showModal()
    element.querySelector<HTMLElement>('[data-initial-focus]')?.focus()
    return () => element.close()
  }, [])
  return <dialog ref={dialog} className={wide ? 'dialog wide' : 'dialog'} aria-labelledby={titleId} onKeyDown={onKeyDown} onCancel={event => {
    event.preventDefault()
    if (!busy) close()
  }}>
    <header><h2 id={titleId}>{title}</h2><button type="button" className="icon-button dialog-close" aria-label="关闭" title="关闭" disabled={busy} onClick={close}><X size={15} /></button></header>
    {children}
  </dialog>
}

export function errorText(error: unknown) {
  return (error instanceof Error ? error.message : String(error)).replace(/^Error invoking remote method '[^']+': Error: /, '')
}
