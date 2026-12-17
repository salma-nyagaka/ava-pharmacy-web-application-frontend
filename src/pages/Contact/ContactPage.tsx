import { useState } from 'react'
import { useNavigate, Link } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext'
import { supportService } from '../../services/supportService'
import { useSiteSettings } from '../../context/SiteSettingsContext'
import '../../styles/pages/ContactPage.css'

function ContactPage() {
  const { settings } = useSiteSettings()
  const { isLoggedIn } = useAuth()
  const navigate=useNavigate()
  const [message,setMessage]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('')

  return (
    <div className="contact">
      <section className="contact__hero">
        <div className="container">
          <div className="contact__layout">

            {/* Left - info */}
            <div className="contact__info">
              <h1 className="contact__info-title">Contact us</h1>
              <p className="contact__info-sub">Have a question? We're here to help.</p>

              <div className="contact__details">
                <div className="contact__detail">
                  <span className="contact__detail-icon">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M21 10c0 7-9 13-9 13S3 17 3 10a9 9 0 0 1 18 0z"/>
                      <circle cx="12" cy="10" r="3"/>
                    </svg>
                  </span>
                  <div>
                    <strong>Store Locations</strong>
                    {(settings.storeLocations.length ? settings.storeLocations : [settings.supportAddress]).map((location, index) => (
                      <span key={`${index}-${location}`}>{location}</span>
                    ))}
                  </div>
                </div>

                <div className="contact__detail">
                  <span className="contact__detail-icon">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07A19.5 19.5 0 0 1 4.69 12 19.79 19.79 0 0 1 1.61 3.41 2 2 0 0 1 3.6 1.24h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L7.91 8.4a16 16 0 0 0 6 6l.95-.95a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7a2 2 0 0 1 1.72 2.02z"/>
                    </svg>
                  </span>
                  <div>
                    <strong>Call Us</strong>
                    <span>{settings.supportPhone}</span>
                  </div>
                </div>

                <div className="contact__detail">
                  <span className="contact__detail-icon">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/>
                      <polyline points="22,6 12,13 2,6"/>
                    </svg>
                  </span>
                  <div>
                    <strong>Email Us</strong>
                    <span>{settings.supportEmail}</span>
                  </div>
                </div>

                <div className="contact__detail">
                  <span className="contact__detail-icon">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <circle cx="12" cy="12" r="10"/>
                      <polyline points="12 6 12 12 16 14"/>
                    </svg>
                  </span>
                  <div>
                    <strong>Office Hours</strong>
                    <span>{settings.supportHours}</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Right - form */}
            <div className="contact__form-card">
              <h2 className="contact__form-title">Send a message</h2>
              <p>Use a secure support ticket to receive replies and track resolution.</p>
              {isLoggedIn ? <form className="contact__form" onSubmit={event=>{event.preventDefault();setBusy(true);setError('');void supportService.create({subject:message.trim(),channel:'other'}).then(ticket=>navigate(`/account/support?ticket=${ticket.backendId}`)).catch(()=>setError('Your ticket could not be created. Please try again.')).finally(()=>setBusy(false))}}>
                <label>Support message<textarea rows={5} required maxLength={500} value={message} onChange={event=>setMessage(event.target.value)} /></label>
                {error&&<p role="alert">{error}</p>}
                <button type="submit" disabled={busy||!message.trim()} className="btn btn--primary contact__submit">Create support ticket</button>
              </form> : <Link className="btn btn--primary" to="/login?redirect=%2Faccount%2Fsupport">Sign in for support</Link>}

            </div>

          </div>
        </div>
      </section>

    </div>
  )
}

export default ContactPage
