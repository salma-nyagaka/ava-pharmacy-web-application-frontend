import { isOwnChatMessage } from '../utils/chatMessageOwnership'
import { useEffect, useId, useRef, useState } from 'react'
import type { PrescriptionRecord } from '../data/prescriptions'
import { buildClarificationThread } from '../utils/prescriptionConversation'
import { mergePrescriptionFiles } from '../utils/prescriptionFiles'
import { downloadAttachment } from '../utils/downloadAttachment'
import '../styles/components/PrescriptionClarificationChat.css'

type Props = {
  prescription: PrescriptionRecord
  viewer: 'patient' | 'staff'
  currentUser?: { id: number | string; name: string } | null
  value: string
  onChange: (value: string) => void
  onSend: (message: string, files: File[]) => Promise<void>
  focusComposer?: boolean
  readOnly?: boolean
}

function messageTime(value: string) {
  const date = new Date(value)
  return Number.isFinite(date.getTime())
    ? date.toLocaleString('en-KE', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
    : value
}

function sendError(error: unknown) {
  const payload = (error as { response?: { data?: { error?: { message?: string }; detail?: string } } })?.response?.data
  return payload?.error?.message || (typeof payload?.detail === 'string' ? payload.detail : '') || (error instanceof Error ? error.message : '') || 'Message could not be sent. Please try again.'
}

function SelectedAttachment({ file, disabled, onRemove }: { file: File; disabled: boolean; onRemove: () => void }) {
  const [preview, setPreview] = useState('')
  useEffect(() => {
    if (!file.type.startsWith('image/')) return
    const url = URL.createObjectURL(file)
    setPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [file])
  return (
    <li className="rx-chat__pending-file">
      {preview ? <img src={preview} alt={file.name} /> : <span className="rx-chat__file-icon" aria-hidden="true">{file.type.startsWith('image/') ? 'IMG' : 'PDF'}</span>}
      <span className="rx-chat__file-name" title={file.name}>{file.name}</span>
      <button className="rx-chat__remove-file" type="button" disabled={disabled} onClick={onRemove} aria-label={`Remove attachment ${file.name}`}>×</button>
    </li>
  )
}

export default function PrescriptionClarificationChat({ prescription, viewer, currentUser, value, onChange, onSend, focusComposer = false, readOnly = false }: Props) {
  const composerId = useId()
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const [files, setFiles] = useState<File[]>([])
  const [downloads, setDownloads] = useState<Record<string, 'loading' | 'error' | undefined>>({})
  const activeDownloads = useRef(new Set<string>())
  const fileInput = useRef<HTMLInputElement>(null)
  const sendingRef = useRef(false)
  const mounted = useRef(true)
  const history = useRef<HTMLDivElement>(null)
  const composer = useRef<HTMLTextAreaElement>(null)
  const messages = buildClarificationThread(prescription)
  const messageFiles = new Set(messages.flatMap(message => message.attachments?.map(file => file.url) || []))
  const sharedFiles = viewer === 'staff' ? [...new Set(prescription.files)].filter(url => !messageFiles.has(url)).map((url, index) => {
    let name = url.split('?')[0].split('/').pop() || `Prescription file ${index + 1}`
    try { name = decodeURIComponent(name) } catch { /* Keep the original filename if it is not URI encoded. */ }
    return { url, name }
  }) : []
  const canReply = !readOnly && (viewer === 'staff' || prescription.status === 'Clarification')
  const lastMessage = messages[messages.length - 1]
  const awaitingCustomer = prescription.status === 'Clarification'
  const canAttach = viewer === 'patient'
  const hasContent = Boolean(value.trim() || files.length)

  const handleDownload = async (url: string, name: string) => {
    if (activeDownloads.current.has(url)) return
    activeDownloads.current.add(url)
    setDownloads(current => ({ ...current, [url]: 'loading' }))
    try {
      await downloadAttachment(url, name)
      if (mounted.current) setDownloads(current => ({ ...current, [url]: undefined }))
    } catch {
      if (mounted.current) setDownloads(current => ({ ...current, [url]: 'error' }))
    } finally {
      activeDownloads.current.delete(url)
    }
  }

  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  useEffect(() => {
    if (history.current) history.current.scrollTop = history.current.scrollHeight
  }, [prescription.id, lastMessage?.id, lastMessage?.createdAt, lastMessage?.message])

  useEffect(() => {
    if (focusComposer && canReply) composer.current?.focus()
  }, [focusComposer, canReply])

  const send = async () => {
    const message = value.trim()
    if ((!message && !files.length) || !canReply || sendingRef.current) return
    sendingRef.current = true
    setSending(true)
    setError('')
    try {
      await onSend(message, files)
      if (mounted.current) {
        onChange('')
        setFiles([])
        composer.current?.focus({ preventScroll: true })
      }
    } catch (error) {
      if (mounted.current) setError(sendError(error))
    } finally {
      sendingRef.current = false
      if (mounted.current) setSending(false)
    }
  }

  return (
    <section className="rx-chat" aria-label="Prescription clarification chat">
      <header className="rx-chat__header">
        <span className="rx-chat__icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><path d="M21 11.5a8.4 8.4 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.4 8.4 0 0 1-3.8-.9L3 21l1.9-5.7a8.4 8.4 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.4 8.4 0 0 1 3.8-.9h.5a8.5 8.5 0 0 1 8 8v.5Z"/><path d="M8 11h8M8 14h5"/></svg>
        </span>
        <div className="rx-chat__heading">
          <h3>Clarification chat</h3>
          <p>{viewer === 'patient' ? 'You and the pharmacy team' : `Customer · ${prescription.patient}`}</p>
        </div>
        <span className={`rx-chat__status${awaitingCustomer ? ' rx-chat__status--waiting' : ''}`}>
          {awaitingCustomer ? (viewer === 'patient' ? 'Reply needed' : 'Awaiting reply') : prescription.status === 'Pending' ? 'In review' : prescription.status}
        </span>
      </header>

      {sharedFiles.length > 0 && <details className="rx-chat__shared-files" open>
        <summary>Prescription files · {sharedFiles.length}</summary>
        <ul>{sharedFiles.map(file => <li key={file.url}>
          <a href={file.url} target="_blank" rel="noreferrer" title={file.name}>{file.name}</a>
          <button type="button" className="rx-chat__download" disabled={downloads[file.url] === 'loading'} onClick={() => void handleDownload(file.url, file.name)} aria-label={`Download ${file.name}`}>{downloads[file.url] === 'loading' ? 'Downloading…' : 'Download'}</button>
          {downloads[file.url] === 'error' && <span className="rx-chat__download-error" role="alert">Download failed. Please try again.</span>}
        </li>)}</ul>
      </details>}

      <div ref={history} className="rx-chat__history" role="log" aria-label="Clarification messages" aria-live="polite" aria-relevant="additions text" tabIndex={0}>
        {messages.length ? messages.map((entry) => {
          const patientMessage = entry.senderRole === 'patient'
          const outgoing = entry.senderRole !== 'system' && isOwnChatMessage(entry.senderId, currentUser?.id, entry.senderName || entry.senderDisplay, currentUser?.name)
          return (
            <article key={`${entry.id}-${entry.createdAt}`} data-chat-side={outgoing ? 'outgoing' : 'incoming'} className={`rx-chat__message${outgoing ? ' rx-chat__message--outgoing' : ''}`}>
              <div className="rx-chat__sender">
                <strong>{outgoing ? 'You' : entry.senderDisplay || entry.senderName || (patientMessage ? prescription.patient || 'Customer' : 'Pharmacy team')}</strong>
                <span>{patientMessage ? 'Customer' : entry.senderRole === 'admin' ? 'Admin' : 'Pharmacy'}</span>
              </div>
              {entry.message && <p>{entry.message}</p>}
              {!!entry.attachments?.length && <div className="rx-chat__sent-files">{entry.attachments.map((attachment) => (
                <div key={attachment.id || attachment.url} className="rx-chat__sent-file">
                  <a className="rx-chat__file-preview" href={attachment.url} target="_blank" rel="noreferrer" aria-label={`Preview ${attachment.name} (opens in a new tab)`}>
                  {/\.(png|jpe?g)$/i.test(attachment.name) ? <img src={attachment.url} alt={attachment.name} loading="lazy" /> : <span className="rx-chat__file-icon" aria-hidden="true">PDF</span>}
                  <span>{attachment.name}</span>
                  </a>
                  <button type="button" className="rx-chat__download" disabled={downloads[attachment.url] === 'loading'} onClick={() => void handleDownload(attachment.url, attachment.name)} aria-label={`Download ${attachment.name}`}>
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M12 3v12m-4-4 4 4 4-4M5 16v4h14v-4" /></svg>
                    {downloads[attachment.url] === 'loading' ? 'Downloading…' : 'Download'}
                  </button>
                  {downloads[attachment.url] === 'error' && <span className="rx-chat__download-error" role="alert">Download failed. Please try again.</span>}
                </div>
              ))}</div>}
              <time dateTime={entry.createdAt}>{messageTime(entry.createdAt)}</time>
            </article>
          )
        }) : (
          <div className="rx-chat__empty">
            <strong>Start a conversation</strong>
            <p>{viewer === 'staff' ? 'Ask for the details or documents you need. The customer can reply here.' : 'Messages from your pharmacy team will appear here.'}</p>
          </div>
        )}
      </div>

      {canReply ? (
        <form className="rx-chat__composer" onSubmit={(event) => { event.preventDefault(); void send() }} aria-busy={sending}>
          <label className="rx-chat__label" htmlFor={composerId}>{viewer === 'patient' ? 'Reply to pharmacy' : 'Message to customer'}</label>
          {canAttach && <input
            ref={fileInput}
            className="rx-chat__file-input"
            type="file"
            aria-label="Choose chat attachments"
            accept="image/jpeg,image/png,application/pdf"
            multiple
            hidden
            disabled={sending || prescription.files.length + files.length >= 5}
            onChange={(event) => {
              try {
                setFiles(mergePrescriptionFiles(files, Array.from(event.target.files || []), prescription.files.length))
                setError('')
              } catch (error) {
                setError(error instanceof Error ? error.message : 'Unable to attach these files.')
              }
              event.target.value = ''
            }}
          />}
          {files.length > 0 && <ul className="rx-chat__pending-files" aria-label="Selected attachments">
            {files.map((file, index) => <SelectedAttachment key={`${file.name}-${file.size}-${file.lastModified}`} file={file} disabled={sending} onRemove={() => setFiles((current) => current.filter((_, i) => i !== index))} />)}
          </ul>}
          <div className="rx-chat__input-row">
            {canAttach && <button className="rx-chat__attach" type="button" aria-label="Attach image or PDF" title="Attach image or PDF" disabled={sending || prescription.files.length + files.length >= 5} onClick={() => fileInput.current?.click()}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="m21.4 11.6-9.2 9.2a6 6 0 0 1-8.5-8.5l10-10a4 4 0 0 1 5.7 5.7l-10 10a2 2 0 0 1-2.8-2.8l9.2-9.2"/></svg>
            </button>}
            <textarea
              id={composerId}
              ref={composer}
              rows={2}
              value={value}
              disabled={sending}
              placeholder={viewer === 'patient' ? 'Type your reply…' : 'What would you like to clarify?'}
              onChange={(event) => { onChange(event.target.value); setError('') }}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault()
                  void send()
                }
              }}
            />
            <button className="rx-chat__send" type="submit" disabled={sending || !hasContent}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="m22 2-7 20-4-9-9-4L22 2ZM22 2 11 13"/></svg>
              {sending ? 'Sending…' : 'Send'}
            </button>
          </div>
          <p className="rx-chat__hint">{canAttach ? `${files.length ? `${files.length} attachment${files.length === 1 ? '' : 's'} · ` : ''}JPG, PNG or PDF · 5 MB per file · Up to 5 files total` : 'Enter to send · Shift + Enter for a new line'}</p>
          {error && <p className="rx-chat__error" role="alert">{error}</p>}
        </form>
      ) : (
        <div className="rx-chat__notice" role="status">
          {prescription.status === 'Pending' ? 'Your response is with the pharmacy team for review. Any new messages will appear here.' : 'This conversation is read-only. Your messages remain available here.'}
        </div>
      )}
    </section>
  )
}
