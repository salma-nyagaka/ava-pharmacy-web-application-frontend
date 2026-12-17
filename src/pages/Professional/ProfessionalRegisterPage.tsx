import { preferredScrollBehavior } from '../../utils/motion'
import React, { useEffect, useId, useMemo, useRef, useState } from 'react'
import {
  professionalRegistrationService,
  ProfessionalRegistrationError,
  type ProfessionalRegistrationType,
} from '../../services/professionalRegistrationService'
import { TurnstileChallenge } from '../../components/Security/TurnstileChallenge'
import { appendBotPayload, isBotChallengeEnabled } from '../../services/botProtectionService'
import '../../styles/pages/ProfessionalRegisterPage.css'

type ProfType = 'Doctor' | 'Pediatrician' | 'Lab Partner'

const DOCTOR_SPECIALTIES = [
  'General Medicine', 'Family Medicine', 'Internal Medicine', 'Cardiology',
  'Dermatology', 'Gynaecology & Obstetrics', 'Orthopaedics', 'ENT (Ear, Nose & Throat)',
  'Neurology', 'Oncology', 'Psychiatry & Mental Health', 'Ophthalmology',
  'Gastroenterology', 'Nephrology', 'Endocrinology', 'Pulmonology',
  'Urology', 'Rheumatology', 'General Surgery', 'Anaesthesiology',
]

const PEDIATRICIAN_SPECIALTIES = [
  'General Paediatrics', 'Neonatology', 'Paediatric Cardiology', 'Paediatric Neurology',
  'Paediatric Oncology', 'Paediatric Surgery', 'Paediatric Pulmonology',
  'Paediatric Gastroenterology', 'Paediatric Endocrinology', 'Paediatric Nephrology',
  'Developmental Paediatrics', 'Paediatric Emergency Medicine', 'Paediatric Infectious Disease',
]

const DOCTOR_DOCS = [
  'Medical licence (KMB-issued)', 'National ID / Passport',
  'Professional indemnity insurance', 'Certificate of good standing',
  'Clinic / hospital affiliation letter',
]

const PEDIATRICIAN_DOCS = [
  'Paediatric specialist certificate', 'National ID / Passport',
  'Professional indemnity insurance', 'Certificate of good standing',
  'Hospital / NICU affiliation letter',
]

const LAB_PARTNER_DOCS = [
  'Company registration certificate', 'Tax compliance certificate',
  'Lead laboratory licence or accreditation certificate', 'Professional indemnity insurance',
  'Quality management policy',
]
const CV_RESUME_DOC = 'CV / Resume'

const LANGUAGES = [
  'Afrikaans', 'Akan', 'Albanian', 'Amharic', 'Arabic', 'Armenian', 'Assamese', 'Azerbaijani',
  'Bambara', 'Basque', 'Belarusian', 'Bengali', 'Berber', 'Bhojpuri', 'Bosnian', 'Bulgarian',
  'Burmese', 'Catalan', 'Cebuano', 'Chichewa', 'Chinese (Cantonese)', 'Chinese (Mandarin)',
  'Corsican', 'Croatian', 'Czech', 'Danish', 'Dholuo', 'Dutch', 'English', 'Esperanto',
  'Estonian', 'Ewe', 'Faroese', 'Filipino', 'Finnish', 'French', 'Frisian', 'Galician',
  'Georgian', 'German', 'Greek', 'Gujarati', 'Haitian Creole', 'Hausa', 'Hawaiian',
  'Hebrew', 'Hindi', 'Hmong', 'Hungarian', 'Icelandic', 'Igbo', 'Indonesian', 'Irish',
  'Italian', 'Japanese', 'Javanese', 'Kannada', 'Kazakh', 'Kikuyu', 'Kinyarwanda',
  'Kirghiz', 'Korean', 'Kurdish', 'Lao', 'Latin', 'Latvian', 'Lithuanian', 'Luganda',
  'Luhya', 'Luo', 'Luxembourgish', 'Macedonian', 'Maasai', 'Malagasy', 'Malay',
  'Malayalam', 'Maltese', 'Maori', 'Marathi', 'Mongolian', 'Nepali', 'Norwegian',
  'Odia', 'Pashto', 'Persian', 'Polish', 'Portuguese', 'Punjabi', 'Romanian', 'Russian',
  'Samoan', 'Sanskrit', 'Scots Gaelic', 'Serbian', 'Sesotho', 'Setswana', 'Shona',
  'Sindhi', 'Sinhala', 'Slovak', 'Slovenian', 'Somali', 'Spanish', 'Sundanese',
  'Swahili', 'Swedish', 'Tagalog', 'Tamil', 'Tatar', 'Telugu', 'Thai', 'Tigrinya',
  'Tongan', 'Turkish', 'Turkmen', 'Ukrainian', 'Urdu', 'Uzbek', 'Vietnamese', 'Welsh',
  'Wolof', 'Xhosa', 'Yiddish', 'Yoruba', 'Zulu',
  'Kamba', 'Giriama', 'Meru', 'Embu', 'Kalenjin', 'Taita', 'Turkana', 'Samburu',
]
const PAYOUT_METHODS = ['M-Pesa', 'Bank Transfer'] as const

const PROFESSIONAL_TYPE_MAP: Record<ProfType, string> = {
  Doctor: 'doctor',
  Pediatrician: 'pediatrician',
  'Lab Partner': 'lab_partner',
}

const API_TO_FORM_ERROR_MAP: Record<string, string> = {
  type: 'type',
  name: 'name',
  email: 'email',
  phone: 'phone',
  phone_number: 'phone',
  license: 'license',
  license_number: 'license',
  licenseBoard: 'licenseBoard',
  license_board: 'licenseBoard',
  licenseCountry: 'licenseCountry',
  license_country: 'licenseCountry',
  licenseExpiry: 'licenseExpiry',
  license_expiry: 'licenseExpiry',
  idNumber: 'idNumber',
  id_number: 'idNumber',
  specialty: 'specialty',
  facility: 'facility',
  labName: 'labName',
  labLocation: 'labLocation',
  labAccreditation: 'labAccreditation',
  payoutMethod: 'payoutMethod',
  payout_method: 'payoutMethod',
  payoutAccount: 'payoutAccount',
  payout_account: 'payoutAccount',
  experience: 'experience',
  years_experience: 'experience',
  languages: 'languages',
  availability: 'availability',
  availability_hours: 'availability',
  backgroundConsent: 'backgroundConsent',
  background_consent: 'backgroundConsent',
  complianceDeclaration: 'complianceDeclaration',
  compliance_declaration: 'complianceDeclaration',
  agreedToTerms: 'terms',
  agreed_to_terms: 'terms',
  documentNames: 'docChecklist',
  document_names: 'docChecklist',
  documents: 'docChecklist',
  cvNames: 'docChecklist',
  cv_names: 'docChecklist',
}

const mergeFiles = (current: File[], incoming: File[]) => {
  const seen = new Set(current.map((f) => `${f.name}:${f.size}`))
  return [...current, ...incoming.filter((f) => !seen.has(`${f.name}:${f.size}`))]
}

const formatFileSize = (size: number) => {
  if (size < 1024 * 1024) return `${Math.max(1, Math.round(size / 1024))} KB`
  return `${(size / (1024 * 1024)).toFixed(1)} MB`
}

const blank = () => ({
  name: '', email: '', phone: '',
  license: '', licenseBoard: '', licenseCountry: 'Kenya', licenseExpiry: '', idNumber: '',
  specialty: '', facility: '', labName: '', labLocation: '', labAccreditation: '',
  experience: '', availability: '', fee: '',
  county: '', address: '', bio: '',
  languages: ['English', 'Swahili'] as string[],
  payoutMethod: 'M-Pesa' as (typeof PAYOUT_METHODS)[number],
  payoutAccount: '',
  ref1Name: '', ref1Email: '', ref1Phone: '',
  ref2Name: '', ref2Email: '', ref2Phone: '',
  docChecklist: [] as string[],
  backgroundConsent: false, complianceDeclaration: false, agreedToTerms: false,
})

const STEPS = ['Role', 'Personal', 'Credentials', 'Practice', 'References', 'Documents', 'Confirm']
const TOTAL_STEPS = STEPS.length
const UI_TEST_MODE = false

const ROLE_CARDS: Array<{ type: ProfType; icon: React.ReactNode; tagline: string; perks: string[] }> = [
  {
    type: 'Doctor',
    tagline: 'General practitioners & specialists',
    perks: ['Online chat consultations', 'Electronic prescription tools', 'Earnings and payout tracking'],
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="12" cy="7.5" r="3.5"/>
        <path d="M5 19.5c1.6-3.5 11.4-3.5 14 0"/>
        <path d="M16.5 12.5v4M14.5 14.5h4"/>
      </svg>
    ),
  },
  {
    type: 'Pediatrician',
    tagline: 'Infant, child & adolescent health',
    perks: ['Child-focused patient pool', 'Specialised consultation flows', 'Flexible scheduling'],
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="12" cy="7" r="3"/>
        <path d="M7 19c1-3 9-3 10 0"/>
        <path d="M9.5 11.5c.6 1.4 4.4 1.4 5 0"/>
      </svg>
    ),
  },
  {
    type: 'Lab Partner',
    tagline: 'Diagnostic laboratory organisations',
    perks: ['Register multiple laboratory branches', 'Integrated results delivery', 'Verified partner badge'],
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M9 3v8l-5 8h16l-5-8V3"/>
        <path d="M7 8h10"/>
        <circle cx="14.5" cy="17" r="1"/>
      </svg>
    ),
  },
]

function CheckIcon() {
  return (
    <svg viewBox="0 0 12 12" fill="none" width="13" height="13">
      <path d="M2 6l3 3 5-5" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"/>
    </svg>
  )
}

function Field({ label, required, optional, error, hint, children }: {
  label: string; required?: boolean; optional?: boolean; error?: string; hint?: string; children: React.ReactNode
}) {
  const id = useId()
  let associated = false
  let controlId: string | undefined
  const fields = React.Children.map(children, (child) => {
    if (!associated && React.isValidElement<React.InputHTMLAttributes<HTMLInputElement>>(child)
      && typeof child.type === 'string' && ['input', 'select', 'textarea'].includes(child.type)) {
      associated = true
      controlId = child.props.id || `${id}-control`
      return React.cloneElement(child, {
        id: controlId,
        'aria-labelledby': `${id}-label`,
        'aria-invalid': Boolean(error),
        'aria-describedby': error || hint ? `${id}-feedback` : undefined,
      })
    }
    return child
  })
  return (
    <div className={`pr-field ${error ? 'pr-field--error' : ''}`} role="group" aria-labelledby={`${id}-label`}>
      <label id={`${id}-label`} htmlFor={controlId} className="pr-field__label">
        {label}
        {!UI_TEST_MODE && required && <span className="pr-field__req">Required</span>}
        {optional && <span className="pr-field__opt">Optional</span>}
      </label>
      {fields}
      {hint && !error && <p id={`${id}-feedback`} className="pr-field__hint">{hint}</p>}
      {error && <p id={`${id}-feedback`} role="alert" className="pr-field__err">{error}</p>}
    </div>
  )
}

function ProfessionalRegisterPage() {
  const [type, setType] = useState<ProfType | null>(null)
  const [form, setForm] = useState(blank())
  const [documentUploads, setDocumentUploads] = useState<Record<string, File[]>>({})
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [submitted, setSubmitted] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState('')
  const [successDetail, setSuccessDetail] = useState('')
  const [successSteps, setSuccessSteps] = useState<string[]>([])
  const [website, setWebsite] = useState('')
  const [challengeToken, setChallengeToken] = useState('')
  const [challengeResetKey, setChallengeResetKey] = useState(0)
  const challengeRequired = isBotChallengeEnabled()
  const [currentStep, setCurrentStep] = useState(1)
  const [langOpen, setLangOpen] = useState(false)
  const [langQuery, setLangQuery] = useState('')
  const [langActiveIndex, setLangActiveIndex] = useState(-1)
  const langRef = useRef<HTMLDivElement | null>(null)
  const langTriggerRef = useRef<HTMLButtonElement | null>(null)
  const langSearchRef = useRef<HTMLInputElement | null>(null)

  const filteredLanguages = useMemo(() => {
    const query = langQuery.trim().toLowerCase()
    if (!query) return LANGUAGES
    return LANGUAGES.filter((lang) => lang.toLowerCase().includes(query))
  }, [langQuery])

  useEffect(() => {
    if (!langOpen) return
    const handleClick = (event: MouseEvent) => {
      if (!langRef.current) return
      if (!langRef.current.contains(event.target as Node)) {
        setLangOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClick)
    return () => document.removeEventListener('mousedown', handleClick)
  }, [langOpen])

  useEffect(() => {
    if (!langOpen) {
      setLangQuery('')
      setLangActiveIndex(-1)
      return
    }
    setTimeout(() => langSearchRef.current?.focus(), 0)
  }, [langOpen])

  useEffect(() => {
    if (!langOpen) return
    setLangActiveIndex(filteredLanguages.length > 0 ? 0 : -1)
  }, [filteredLanguages, langOpen])

  const specialties = type === 'Doctor' ? DOCTOR_SPECIALTIES
    : type === 'Pediatrician' ? PEDIATRICIAN_SPECIALTIES
    : []

  const requiredDocs = type === 'Doctor' ? DOCTOR_DOCS
    : type === 'Pediatrician' ? PEDIATRICIAN_DOCS
    : LAB_PARTNER_DOCS
  const applicationDocs = [...requiredDocs, CV_RESUME_DOC]

  const clearFieldError = (key: string) => {
    setErrors((prev) => {
      if (!prev[key]) return prev
      const next = { ...prev }
      delete next[key]
      return next
    })
    setSubmitError('')
  }

  const set = <K extends keyof ReturnType<typeof blank>>(key: K, value: ReturnType<typeof blank>[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }))
    clearFieldError(key as string)
  }

  const toggleLanguage = (lang: string) =>
    set('languages', form.languages.includes(lang)
      ? form.languages.filter((l) => l !== lang)
      : [...form.languages, lang])

  const clearLanguages = () => set('languages', [])

  const handleLangKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (!langOpen) return
    if (event.key === 'Escape') {
      event.preventDefault()
      setLangOpen(false)
      langTriggerRef.current?.focus()
      return
    }

    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      if (filteredLanguages.length === 0) return
      setLangActiveIndex((prev) => {
        const next = event.key === 'ArrowDown' ? prev + 1 : prev - 1
        if (next < 0) return filteredLanguages.length - 1
        if (next >= filteredLanguages.length) return 0
        return next
      })
      return
    }

    if (event.key === 'Enter' || event.key === ' ') {
      if (langActiveIndex < 0 || langActiveIndex >= filteredLanguages.length) return
      event.preventDefault()
      const selected = filteredLanguages[langActiveIndex]
      toggleLanguage(selected)
    }
  }

  const toggleDoc = (doc: string) =>
    set('docChecklist', form.docChecklist.includes(doc)
      ? form.docChecklist.filter((d) => d !== doc)
      : [...form.docChecklist, doc])

  const addDocumentFiles = (doc: string, files: File[]) => {
    if (files.length === 0) return
    setDocumentUploads((current) => ({
      ...current,
      [doc]: mergeFiles(current[doc] ?? [], files),
    }))
    if (!form.docChecklist.includes(doc)) {
      set('docChecklist', [...form.docChecklist, doc])
    }
  }

  const removeDocumentFile = (doc: string, file: File) => {
    const remainingForDoc = (documentUploads[doc] ?? []).filter((entry) => entry !== file)
    setDocumentUploads((current) => {
      const remaining = (current[doc] ?? []).filter((entry) => entry !== file)
      const next = { ...current }
      if (remaining.length > 0) {
        next[doc] = remaining
      } else {
        delete next[doc]
      }
      return next
    })
    if (remainingForDoc.length === 0) {
      setForm((prev) => ({
        ...prev,
        docChecklist: prev.docChecklist.filter((entry) => entry !== doc),
      }))
    }
  }

  const toPayoutMethod = (value: (typeof PAYOUT_METHODS)[number]) =>
    value === 'M-Pesa' ? 'mpesa' : 'bank_transfer'

  const validateStep = (step: number): boolean => {
    if (UI_TEST_MODE) return true
    const e: Record<string, string> = {}
    if (step === 1) {
      if (!type) e.type = 'Please select your professional type.'
    } else if (step === 2) {
      if (!form.name.trim()) e.name = type === 'Lab Partner' ? 'Primary contact name is required.' : 'Full name is required.'
      if (!form.email.trim()) e.email = 'Email address is required.'
      if (!form.phone.trim()) e.phone = 'Phone number is required.'
      if (type === 'Lab Partner') {
        if (!form.labName.trim()) e.labName = 'Legal organisation name is required.'
        if (!form.labLocation.trim()) e.labLocation = 'Primary operating location is required.'
      }
    } else if (step === 3) {
      if (type === 'Lab Partner') {
        if (!form.labAccreditation.trim()) e.labAccreditation = 'Accreditation or quality certification reference is required.'
        if (!form.license.trim()) e.license = 'Lead laboratory or operating licence number is required.'
      } else {
        if (!form.license.trim()) e.license = 'License number is required.'
        if (!form.licenseBoard.trim()) e.licenseBoard = 'Licensing board is required.'
        if (!form.licenseExpiry.trim()) e.licenseExpiry = 'License expiry date is required.'
        if (!form.idNumber.trim()) e.idNumber = 'ID / Passport number is required.'
        if (!form.specialty) e.specialty = 'Please select a specialty.'
      }
    } else if (step === 4) {
      if (!form.payoutAccount.trim()) e.payoutAccount = 'Payout account is required.'
    } else if (step === 5) {
      if (!form.backgroundConsent) e.backgroundConsent = 'Background check consent is required.'
      if (!form.complianceDeclaration) e.complianceDeclaration = 'Compliance declaration is required.'
    } else if (step === 6) {
      const missingDocuments = applicationDocs.filter((doc) => (documentUploads[doc] ?? []).length === 0)
      if (missingDocuments.length > 0) {
        e.docChecklist = `Upload all required documents: ${missingDocuments.join(', ')}.`
      }
    } else if (step === 7) {
      if (!form.agreedToTerms) e.terms = 'You must agree to the terms to proceed.'
    }
    setErrors(e)
    if (Object.keys(e).length > 0) {
      window.requestAnimationFrame(() => document.querySelector<HTMLElement>('.pr-field [aria-invalid="true"]')?.focus())
    }
    return Object.keys(e).length === 0
  }

  const stepForErrors = (fieldErrors: Record<string, string>) => {
    const keys = new Set(Object.keys(fieldErrors))
    if (keys.has('type')) return 1
    if (['name', 'email', 'phone', 'labName', 'labLocation'].some((k) => keys.has(k))) return 2
    if (['license', 'licenseBoard', 'licenseExpiry', 'idNumber', 'specialty', 'labAccreditation'].some((k) => keys.has(k))) return 3
    if (['payoutAccount', 'payoutMethod'].some((k) => keys.has(k))) return 4
    if (['backgroundConsent', 'complianceDeclaration'].some((k) => keys.has(k))) return 5
    if (['docChecklist'].some((k) => keys.has(k))) return 6
    if (keys.has('terms')) return 7
    return currentStep
  }

  const errorSummary = (() => {
    if (UI_TEST_MODE) return []
    const items = new Set<string>()
    if (submitError) items.add(submitError)
    Object.values(errors).forEach((message) => {
      if (message) items.add(message)
    })
    return Array.from(items)
  })()

  const goNext = () => {
    setSubmitError('')
    if (validateStep(currentStep)) {
      setCurrentStep((s) => Math.min(TOTAL_STEPS, s + 1))
      window.scrollTo({ top: 0, behavior: preferredScrollBehavior() })
    }
  }

  const goBack = () => {
    setErrors({})
    setSubmitError('')
    setCurrentStep((s) => Math.max(1, s - 1))
    window.scrollTo({ top: 0, behavior: preferredScrollBehavior() })
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setSubmitError('')
    if (!validateStep(7) || !type) return

    const formData = new FormData()
    const registrationType = PROFESSIONAL_TYPE_MAP[type] as ProfessionalRegistrationType
    formData.append('name', form.name.trim())
    formData.append('email', form.email.trim())
    formData.append('phone', form.phone.trim())
    formData.append('license_number', form.license.trim())
    formData.append('license_board', form.licenseBoard.trim())
    formData.append('license_country', form.licenseCountry.trim())
    if (form.licenseExpiry.trim()) formData.append('license_expiry', form.licenseExpiry.trim())
    formData.append('id_number', form.idNumber.trim())
    formData.append('specialty', form.specialty)
    if (form.facility.trim()) formData.append('facility', form.facility.trim())
    if (form.labName.trim()) formData.append('lab_name', form.labName.trim())
    if (form.labLocation.trim()) formData.append('lab_location', form.labLocation.trim())
    if (form.labAccreditation.trim()) formData.append('lab_accreditation', form.labAccreditation.trim())
    if (form.experience) formData.append('years_experience', String(form.experience))
    if (form.availability.trim()) formData.append('availability', form.availability.trim())

    if (form.county.trim()) formData.append('county', form.county.trim())
    if (form.address.trim()) formData.append('address', form.address.trim())
    if (form.bio.trim()) formData.append('bio', form.bio.trim())
    formData.append('payout_method', toPayoutMethod(form.payoutMethod))
    formData.append('payout_account', form.payoutAccount.trim())
    if (form.ref1Name.trim()) formData.append('ref1_name', form.ref1Name.trim())
    if (form.ref1Email.trim()) formData.append('ref1_email', form.ref1Email.trim())
    if (form.ref1Phone.trim()) formData.append('ref1_phone', form.ref1Phone.trim())
    if (form.ref2Name.trim()) formData.append('ref2_name', form.ref2Name.trim())
    if (form.ref2Email.trim()) formData.append('ref2_email', form.ref2Email.trim())
    if (form.ref2Phone.trim()) formData.append('ref2_phone', form.ref2Phone.trim())
    formData.append('background_consent', String(form.backgroundConsent))
    formData.append('compliance_declaration', String(form.complianceDeclaration))
    formData.append('agreed_to_terms', String(form.agreedToTerms))
    formData.append('languages', JSON.stringify(form.languages))
    const uploadedDocNames = applicationDocs.filter((doc) => (documentUploads[doc] ?? []).length > 0)
    formData.append('doc_checklist', JSON.stringify(uploadedDocNames))
    Object.entries(documentUploads).forEach(([doc, files]) => {
      files.forEach((file) => {
        formData.append(doc === CV_RESUME_DOC ? 'cv_files' : 'documents', file)
      })
    })
    appendBotPayload(formData, website, challengeToken)

    setSubmitting(true)
    try {
      const response = await professionalRegistrationService.submit(registrationType, formData)
      setSuccessDetail(response.detail ?? '')
      setSuccessSteps(Array.isArray(response.next_steps) ? response.next_steps : [])
      setSubmitted(true)
      window.scrollTo({ top: 0, behavior: preferredScrollBehavior() })
    } catch (error) {
      setChallengeToken('')
      setChallengeResetKey((key) => key + 1)
      if (error instanceof ProfessionalRegistrationError) {
        const mapped = Object.entries(error.fieldErrors).reduce<Record<string, string>>((acc, [k, v]) => {
          acc[API_TO_FORM_ERROR_MAP[k] ?? k] = v
          return acc
        }, {})
        setErrors((prev) => ({ ...prev, ...mapped }))
        setSubmitError(Object.keys(mapped).length > 0 ? '' : error.message)
        setCurrentStep(stepForErrors(mapped))
        window.scrollTo({ top: 0, behavior: preferredScrollBehavior() })
      } else {
        setSubmitError('Unable to submit your application right now. Please try again.')
      }
    } finally {
      setSubmitting(false)
    }
  }

  if (submitted) {
    return (
      <div className="pr-page pr-page--success">
        <div className="pr-success">
          <div className="pr-success__icon">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" width="32" height="32">
              <path d="M20 6L9 17l-5-5"/>
            </svg>
          </div>
          <h1 className="pr-success__title">Application submitted!</h1>
          <p className="pr-success__sub">
            {successDetail || <>Thank you, <strong>{form.name}</strong>. Your {type?.toLowerCase()} application is under review.</>}
          </p>
          <div className="pr-success__timeline">
            {((successSteps?.length ?? 0) > 0 ? successSteps : [
              'Application received and confirmation email sent',
              'Admin reviews documents and credentials',
              'Approval email with activation link is sent',
              'You verify email and create your password',
              'Account activates and dashboard access opens',
            ]).map((label, i) => (
              <div key={label} className={`pr-tl-step ${i === 0 ? 'pr-tl-step--done' : ''}`}>
                <div className="pr-tl-dot">{i === 0 ? <CheckIcon /> : i + 1}</div>
                <span className="pr-tl-label">{label}</span>
              </div>
            ))}
          </div>
          <p className="pr-success__contact">
            Questions? <a href="mailto:professionals@avahealth.co.ke">professionals@avahealth.co.ke</a>
          </p>
        </div>
      </div>
    )
  }

  const progress = Math.round((currentStep / TOTAL_STEPS) * 100)

  return (
    <div className="pr-page">
      {/* ── Header ──────────────────────────────── */}
      <div className="pr-header">
        <div className="pr-header__inner">
          <div className="pr-header__brand">
            <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" width="18" height="18" strokeLinecap="round" strokeLinejoin="round">
              <path d="M10 2a8 8 0 1 0 0 16A8 8 0 0 0 10 2z"/><path d="M10 6v4l3 3"/>
            </svg>
            <h1 className="pr-header__title">Join AVA Health</h1>
          </div>
          <div className="pr-header__progress">
            <span>{currentStep} of {TOTAL_STEPS}</span>
            <div className="pr-header__bar">
              <div className="pr-header__fill" style={{ width: `${progress}%` }} />
            </div>
          </div>
        </div>
      </div>

      {/* ── Stepper ──────────────────────────────── */}
      <div className="pr-stepper">
        <div className="pr-stepper__track">
          {STEPS.map((label, i) => {
            const step = i + 1
            const done = step < currentStep
            const active = step === currentStep
            return (
              <React.Fragment key={step}>
                {i > 0 && <div className={`pr-step-line ${done ? 'done' : ''}`} />}
                <div className={`pr-step-node ${done ? 'done' : ''} ${active ? 'active' : ''}`}>
                  <div className="pr-step-circle">
                    {done ? <CheckIcon /> : <span>{step}</span>}
                  </div>
                  <span className="pr-step-name">{label}</span>
                </div>
              </React.Fragment>
            )
          })}
        </div>
      </div>

      {/* ── Step Content ─────────────────────────── */}
      <div className="pr-content">
        {errorSummary.length > 0 && (
          <div className="pr-error-summary" role="alert" aria-live="polite">
            <p className="pr-error-summary__title">Please fix the following before submitting:</p>
            <ul className="pr-error-summary__list">
              {errorSummary.map((message) => (
                <li key={message}>{message}</li>
              ))}
            </ul>
          </div>
        )}

        {/* Step 1_ Role */}
        {currentStep === 1 && (
          <div className="pr-step">
            <div className="pr-step__head">
              <h2 className="pr-step__title">What best describes you?</h2>
              <p className="pr-step__sub">Choose your role to tailor the registration experience.</p>
            </div>
            <div className="pr-role-grid">
              {ROLE_CARDS.map((card) => (
                <button
                  key={card.type}
                  type="button"
                  className={`pr-role-card ${type === card.type ? 'pr-role-card--selected' : ''}`}
                  onClick={() => { setType(card.type); set('specialty', '') }}
                >
                  {type === card.type && (
                    <span className="pr-role-card__check"><CheckIcon /></span>
                  )}
                  <div className="pr-role-card__icon">{card.icon}</div>
                  <div className="pr-role-card__body">
                    <p className="pr-role-card__title">{card.type}</p>
                    <p className="pr-role-card__tag">{card.tagline}</p>
                    <ul className="pr-role-card__perks">
                      {card.perks.map((perk) => (
                        <li key={perk}>
                          <svg viewBox="0 0 12 12" fill="none" width="11" height="11">
                            <path d="M2 6l3 3 5-5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/>
                          </svg>
                          {perk}
                        </li>
                      ))}
                    </ul>
                  </div>
                </button>
              ))}
            </div>
            {errors.type && <p className="pr-field__err" style={{ marginTop: '0.75rem' }}>{errors.type}</p>}
          </div>
        )}

        {/* Step 2_ Personal */}
        {currentStep === 2 && type && (
          <div className="pr-step">
            <div className="pr-step__head">
              <h2 className="pr-step__title">
                {type === 'Lab Partner' ? 'Organisation and authorised contact' : 'Personal information'}
              </h2>
              <p className="pr-step__sub">{type === 'Lab Partner' ? 'We verify the legal partner first. You will register each physical laboratory, its tests, and its collection team after your account is approved.' : 'Provide your contact details so we can review your professional application and send account updates.'}</p>
            </div>
            <div className="pr-fields">
              <Field label={type === 'Lab Partner' ? 'Contact name' : 'Full name'} required error={errors.name}>
                <input
                  type="text"
                  placeholder={type === 'Doctor' || type === 'Pediatrician' ? 'Dr. Jane Mwangi' : 'Alex Kimani'}
                  value={form.name}
                  onChange={(e) => set('name', e.target.value)}
                  className={errors.name ? 'err' : ''}
                />
              </Field>
              <div className="pr-row">
                <Field label="Email address" required error={errors.email}>
                  <input
                    type="email"
                    placeholder={type === 'Lab Partner' ? 'lab@example.com' : 'doctor@example.com'}
                    value={form.email}
                    onChange={(e) => set('email', e.target.value)}
                    className={errors.email ? 'err' : ''}
                  />
                </Field>
                <Field label="Phone number" required error={errors.phone}>
                  <input
                    type="tel"
                    placeholder="+254 700 000 000"
                    value={form.phone}
                    onChange={(e) => set('phone', e.target.value)}
                    className={errors.phone ? 'err' : ''}
                  />
                </Field>
              </div>
              {type === 'Lab Partner' && (
                <div className="pr-row">
                  <Field label="Legal organisation name" required error={errors.labName}>
                    <input
                      type="text"
                      placeholder="Ava Diagnostics Limited"
                      value={form.labName}
                      onChange={(e) => set('labName', e.target.value)}
                      className={errors.labName ? 'err' : ''}
                    />
                  </Field>
                  <Field label="Primary operating location" required error={errors.labLocation}>
                    <input
                      type="text"
                      placeholder="Nairobi, Kenya"
                      value={form.labLocation}
                      onChange={(e) => set('labLocation', e.target.value)}
                      className={errors.labLocation ? 'err' : ''}
                    />
                  </Field>
                </div>
              )}
              <div className="pr-row">
                <Field label={type === 'Lab Partner' ? 'Years in operation' : 'Years of experience'} optional>
                  <input
                    type="number"
                    min="0" max="60"
                    placeholder="5"
                    value={form.experience}
                    onChange={(e) => set('experience', e.target.value)}
                  />
                </Field>
                <Field label="County / Region" optional>
                  <input
                    type="text"
                    placeholder="Nairobi"
                    value={form.county}
                    onChange={(e) => set('county', e.target.value)}
                  />
                </Field>
              </div>
              <Field label="Brief bio" optional hint={type === 'Lab Partner'
                ? 'Describe your organisation, quality standards, and the laboratory network you intend to onboard.'
                : `Your experience, approach to ${type === 'Doctor' ? 'patient' : 'paediatric'} care, and what patients can expect.`}>
                <textarea
                  rows={3}
                  placeholder="Tell us about yourself..."
                  value={form.bio}
                  onChange={(e) => set('bio', e.target.value)}
                />
              </Field>
            </div>
          </div>
        )}

        {/* Step 3_ Credentials */}
        {currentStep === 3 && type && (
          <div className="pr-step">
            <div className="pr-step__head">
              <h2 className="pr-step__title">
                {type === 'Lab Partner' ? 'Partner eligibility and quality credentials' : 'Professional credentials'}
              </h2>
              <p className="pr-step__sub">
                {type === 'Lab Partner'
                  ? 'These establish the legal partner. Each laboratory branch is verified separately after activation.'
                  : 'Your licence and regulatory details for verification.'}
              </p>
            </div>
            <div className="pr-fields">
              {type === 'Lab Partner' ? (
                <div className="pr-row">
                  <Field label="Accreditation or quality certification reference" required error={errors.labAccreditation}>
                    <input
                      type="text"
                      placeholder="KENAS-ACC-XXXX"
                      value={form.labAccreditation}
                      onChange={(e) => set('labAccreditation', e.target.value)}
                      className={errors.labAccreditation ? 'err' : ''}
                    />
                  </Field>
                  <Field label="Lead laboratory or operating licence number" required error={errors.license}>
                    <input
                      type="text"
                      placeholder="LAB-LIC-XXXX"
                      value={form.license}
                      onChange={(e) => set('license', e.target.value)}
                      className={errors.license ? 'err' : ''}
                    />
                  </Field>
                </div>
              ) : (
                <>
                  <div className="pr-row">
                    <Field label="License number" required error={errors.license}>
                      <input
                        type="text"
                        placeholder="KMB-XXXXX"
                        value={form.license}
                        onChange={(e) => set('license', e.target.value)}
                        className={errors.license ? 'err' : ''}
                      />
                    </Field>
                    <Field label="Licensing board" required error={errors.licenseBoard}>
                      <input
                        type="text"
                        placeholder="KMPDC / KMLTTB"
                        value={form.licenseBoard}
                        onChange={(e) => set('licenseBoard', e.target.value)}
                        className={errors.licenseBoard ? 'err' : ''}
                      />
                    </Field>
                  </div>
                  <div className="pr-row">
                    <Field label="License expiry" required error={errors.licenseExpiry}>
                      <input
                        type="date"
                        value={form.licenseExpiry}
                        onChange={(e) => set('licenseExpiry', e.target.value)}
                        className={errors.licenseExpiry ? 'err' : ''}
                      />
                    </Field>
                    <Field label="License country" optional>
                      <input
                        type="text"
                        placeholder="Kenya"
                        value={form.licenseCountry}
                        onChange={(e) => set('licenseCountry', e.target.value)}
                      />
                    </Field>
                  </div>
                  <div className="pr-row">
                    <Field label="ID / Passport number" required error={errors.idNumber}>
                      <input
                        type="text"
                        placeholder="ID or Passport"
                        value={form.idNumber}
                        onChange={(e) => set('idNumber', e.target.value)}
                        className={errors.idNumber ? 'err' : ''}
                      />
                    </Field>
                    <Field label="Specialty" required error={errors.specialty}>
                      <select
                        value={form.specialty}
                        onChange={(e) => set('specialty', e.target.value)}
                        className={errors.specialty ? 'err' : ''}
                      >
                        <option value="">Select specialty</option>
                        {specialties.map((s) => <option key={s} value={s}>{s}</option>)}
                      </select>
                    </Field>
                  </div>
                  {(type === 'Doctor' || type === 'Pediatrician') && (
                    <div className="pr-row">
                      <Field label="Affiliated facility" optional>
                        <input
                          type="text"
                          placeholder="Nairobi Hospital / Independent Practice"
                          value={form.facility}
                          onChange={(e) => set('facility', e.target.value)}
                        />
                      </Field>
                    </div>
                  )}
                  <Field label="Languages spoken" optional error={errors.languages}>
                    <div className="pr-lang-select" ref={langRef}>
                      <button
                        type="button"
                        className="pr-lang-trigger"
                        ref={langTriggerRef}
                        aria-haspopup="listbox"
                        aria-expanded={langOpen}
                        onClick={() => setLangOpen((prev) => !prev)}
                      >
                        <span>
                          {form.languages.length === 0
                            ? 'Select languages'
                            : `${form.languages.slice(0, 3).join(', ')}${form.languages.length > 3 ? ` +${form.languages.length - 3} more` : ''}`}
                        </span>
                        <span className={`pr-lang-caret ${langOpen ? 'open' : ''}`}>▾</span>
                      </button>
                      {langOpen && (
                        <div className="pr-lang-menu">
                          <div className="pr-lang-menu__top">
                            <span>{form.languages.length} selected</span>
                            {form.languages.length > 0 && (
                              <button type="button" className="pr-lang-clear" onClick={clearLanguages}>
                                Clear all
                              </button>
                            )}
                          </div>
                          <div className="pr-lang-search">
                            <input
                              type="text"
                              placeholder="Search languages"
                              value={langQuery}
                              onChange={(e) => setLangQuery(e.target.value)}
                              onKeyDown={handleLangKeyDown}
                              ref={langSearchRef}
                            />
                          </div>
                          <div className="pr-lang-options">
                            {filteredLanguages.length === 0 ? (
                              <p className="pr-lang-empty">No matches found.</p>
                            ) : (
                              filteredLanguages.map((lang, index) => (
                                <label key={lang} className={`pr-lang-option ${form.languages.includes(lang) ? 'on' : ''} ${index === langActiveIndex ? 'active' : ''}`}>
                                  <input
                                    type="checkbox"
                                    checked={form.languages.includes(lang)}
                                    onChange={() => toggleLanguage(lang)}
                                  />
                                  <span>{lang}</span>
                                </label>
                              ))
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                    {form.languages.length > 0 && (
                      <div className="pr-lang-chips">
                        {form.languages.map((lang) => (
                          <button
                            key={lang}
                            type="button"
                            className="pr-pill pr-pill--on"
                            onClick={() => toggleLanguage(lang)}
                          >
                            <CheckIcon />
                            {lang}
                          </button>
                        ))}
                      </div>
                    )}
                  </Field>
                </>
              )}
            </div>
          </div>
        )}

        {/* Step 4_ Practice & Payout */}
        {currentStep === 4 && type && (
          <div className="pr-step">
            <div className="pr-step__head">
              <h2 className="pr-step__title">Practice &amp; payout</h2>
              <p className="pr-step__sub">Where you practice and how you'd like to receive earnings.</p>
            </div>
            <div className="pr-fields">
              <Field label="Primary address" optional>
                <input
                  type="text"
                  placeholder="Clinic address or lab location"
                  value={form.address}
                  onChange={(e) => set('address', e.target.value)}
                />
              </Field>
              <div className="pr-row">
                <Field label="Payout method" required error={errors.payoutMethod}>
                  <div className="pr-payout-toggle">
                    {PAYOUT_METHODS.map((method) => (
                      <button
                        key={method}
                        type="button"
                        className={`pr-payout-btn ${form.payoutMethod === method ? 'pr-payout-btn--on' : ''}`}
                        onClick={() => set('payoutMethod', method)}
                      >
                        {method === 'M-Pesa'
                          ? <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" width="16" height="16"><rect x="4" y="3" width="12" height="14" rx="2"/><path d="M8 7h4M8 10h4M8 13h2"/></svg>
                          : <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" width="16" height="16"><rect x="2" y="5" width="16" height="10" rx="1.5"/><path d="M2 9h16"/></svg>
                        }
                        {method}
                      </button>
                    ))}
                  </div>
                </Field>
                <Field label={form.payoutMethod === 'M-Pesa' ? 'M-Pesa number' : 'Bank account'} required error={errors.payoutAccount}>
                  <input
                    type="text"
                    placeholder={form.payoutMethod === 'M-Pesa' ? '0700 000 000' : 'Account number'}
                    value={form.payoutAccount}
                    onChange={(e) => set('payoutAccount', e.target.value)}
                    className={errors.payoutAccount ? 'err' : ''}
                  />
                </Field>
              </div>
              {(type === 'Doctor' || type === 'Pediatrician') && (
                <div className="pr-row">
                  <div><strong>Standard consultation fee</strong><p>Patient pays KSh 1,500 per consultation. You receive KSh 1,000.</p></div>
                  <Field label="AVA Pharmacy share">
                    <div className="pr-commission-badge">
                      <svg viewBox="0 0 16 16" fill="currentColor" width="14" height="14">
                        <path d="M8 1a7 7 0 1 0 0 14A7 7 0 0 0 8 1zm0 3a.75.75 0 0 1 .75.75v3.5a.75.75 0 0 1-1.5 0v-3.5A.75.75 0 0 1 8 4zm0 7a1 1 0 1 1 0-2 1 1 0 0 1 0 2z"/>
                      </svg>
                      KSh 500 per consultation goes to AVA Pharmacy. No percentage commission is deducted.
                    </div>
                  </Field>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Step 5_ References & Compliance */}
        {currentStep === 5 && (
          <div className="pr-step">
            <div className="pr-step__head">
              <h2 className="pr-step__title">References &amp; compliance</h2>
              <p className="pr-step__sub">Provide two professional referees and confirm compliance.</p>
            </div>
            <div className="pr-fields">
              <div className="pr-ref-pair">
                <div className="pr-ref-block">
                  <p className="pr-ref-block__title">Referee 1</p>
                  <Field label="Name">
                    <input type="text" placeholder="Full name" value={form.ref1Name} onChange={(e) => set('ref1Name', e.target.value)} />
                  </Field>
                  <Field label="Email">
                    <input type="email" placeholder="referee@example.com" value={form.ref1Email} onChange={(e) => set('ref1Email', e.target.value)} />
                  </Field>
                  <Field label="Phone">
                    <input type="tel" placeholder="+254 700 000 000" value={form.ref1Phone} onChange={(e) => set('ref1Phone', e.target.value)} />
                  </Field>
                </div>
                <div className="pr-ref-block">
                  <p className="pr-ref-block__title">Referee 2</p>
                  <Field label="Name">
                    <input type="text" placeholder="Full name" value={form.ref2Name} onChange={(e) => set('ref2Name', e.target.value)} />
                  </Field>
                  <Field label="Email">
                    <input type="email" placeholder="referee@example.com" value={form.ref2Email} onChange={(e) => set('ref2Email', e.target.value)} />
                  </Field>
                  <Field label="Phone">
                    <input type="tel" placeholder="+254 700 000 000" value={form.ref2Phone} onChange={(e) => set('ref2Phone', e.target.value)} />
                  </Field>
                </div>
              </div>

              <div className="pr-consent-list">
                <label className={`pr-consent ${errors.backgroundConsent ? 'pr-consent--err' : ''}`}>
                  <input
                    type="checkbox"
                    checked={form.backgroundConsent}
                    onChange={(e) => { set('backgroundConsent', e.target.checked); setErrors((prev) => ({ ...prev, backgroundConsent: '' })) }}
                  />
                  <span>
                    <strong>Background check consent</strong>
                    <em>I consent to background and credential verification checks by AVA Health.</em>
                  </span>
                </label>
                {errors.backgroundConsent && <p className="pr-field__err">{errors.backgroundConsent}</p>}

                <label className={`pr-consent ${errors.complianceDeclaration ? 'pr-consent--err' : ''}`}>
                  <input
                    type="checkbox"
                    checked={form.complianceDeclaration}
                    onChange={(e) => { set('complianceDeclaration', e.target.checked); setErrors((prev) => ({ ...prev, complianceDeclaration: '' })) }}
                  />
                  <span>
                    <strong>Compliance declaration</strong>
                    <em>I confirm there are no ongoing disciplinary actions against me or my facility.</em>
                  </span>
                </label>
                {errors.complianceDeclaration && <p className="pr-field__err">{errors.complianceDeclaration}</p>}
              </div>
            </div>
          </div>
        )}

        {/* Step 6_ Documents */}
        {currentStep === 6 && (
          <div className="pr-step">
            <div className="pr-step__head">
              <h2 className="pr-step__title">Supporting documents</h2>
              <p className="pr-step__sub">Upload every required credential document, including your CV or resume.</p>
            </div>
            <div className="pr-fields">
              <p className="pr-doc-section-label">
                Documents included in this application <span className="pr-field__req">All required</span>
              </p>
              <div className="pr-doc-grid">
                {applicationDocs.map((doc) => {
                  const files = documentUploads[doc] ?? []
                  const inputId = `document-upload-${doc.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}`
                  const isCv = doc === CV_RESUME_DOC
                  return (
                    <div key={doc} className={`pr-doc-upload-card ${form.docChecklist.includes(doc) ? 'pr-doc-upload-card--on' : ''}`}>
                      <label className="pr-doc-check">
                        <input type="checkbox" checked={form.docChecklist.includes(doc)} onChange={() => toggleDoc(doc)} />
                        <span className="pr-doc-check__box">{form.docChecklist.includes(doc) && <CheckIcon />}</span>
                        <span>{doc}</span>
                      </label>
                      <input
                        id={inputId}
                        type="file"
                        multiple
                        accept={isCv ? '.pdf,.doc,.docx' : '.pdf,.jpg,.jpeg,.png'}
                        className="pr-doc-upload-card__input"
                        onChange={(e) => {
                          addDocumentFiles(doc, Array.from(e.target.files ?? []))
                          e.currentTarget.value = ''
                        }}
                      />
                      <label className="pr-doc-upload-card__button" htmlFor={inputId}>
                        Upload
                      </label>
                      <span className="pr-doc-upload-card__hint">
                        {isCv ? 'PDF, DOC, DOCX' : 'PDF, JPG, PNG'}
                      </span>
                      {files.length > 0 && (
                        <div className="pr-doc-upload-card__files">
                          {files.map((file) => (
                            <div key={`${file.name}:${file.size}`} className="pr-file-item">
                              <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" width="15" height="15">
                                <path d="M13 2H6a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1V5l-2-3z"/>
                                <path d="M13 2v3h2"/>
                              </svg>
                              <span>{file.name} · {formatFileSize(file.size)}</span>
                              <button type="button" onClick={() => removeDocumentFile(doc, file)}>Remove</button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
              {errors.docChecklist && <p className="pr-field__err">{errors.docChecklist}</p>}
            </div>
          </div>
        )}

        {/* Step 7_ Agreement & Submit */}
        {currentStep === 7 && (
          <div className="pr-step">
            <div className="pr-step__head">
              <h2 className="pr-step__title">Review &amp; submit</h2>
              <p className="pr-step__sub">Almost done_ agree to our terms and submit your application.</p>
            </div>
            <div className="pr-fields pr-review-fields">
              <div className="pr-summary-card">
                <div className="pr-summary-row">
                  <span>Role</span><strong>{type === 'Lab Partner' ? 'Laboratory partner organisation' : type}</strong>
                </div>
                <div className="pr-summary-row">
                  <span>Name</span><strong>{form.name || '-'}</strong>
                </div>
                <div className="pr-summary-row">
                  <span>Email</span><strong>{form.email || '-'}</strong>
                </div>
                {type === 'Lab Partner' && (
                  <div className="pr-summary-row">
                    <span>Organisation</span><strong>{form.labName || '-'} · {form.labLocation || '-'}</strong>
                  </div>
                )}
                {form.specialty && (
                  <div className="pr-summary-row">
                    <span>Specialty</span><strong>{form.specialty}</strong>
                  </div>
                )}
                <div className="pr-summary-row">
                  <span>Payout</span><strong>{form.payoutMethod} · {form.payoutAccount || '-'}</strong>
                </div>
                <div className="pr-summary-row">
                  <span>Documents</span><strong>{Object.values(documentUploads).flat().length} file{Object.values(documentUploads).flat().length !== 1 ? 's' : ''} uploaded</strong>
                </div>
              </div>

              <div className="pr-what-next">
                <p className="pr-what-next__title">What happens next?</p>
                <div className="pr-what-next__steps">
                  {(type === 'Lab Partner'
                    ? ['Partner application received and confirmation email sent', 'Admin reviews legal and quality documentation', 'Approval email with activation link is sent', 'You register every laboratory, its services, documents and technicians', 'AVA verifies each laboratory before it can receive patient requests']
                    : ['Application received and confirmation email sent', 'Admin reviews documents and credentials', 'Approval email with activation link is sent', 'You verify your email and create a password', 'Account activates and dashboard access opens']
                  ).map((s, i) => (
                    <div key={s} className="pr-what-next__step">
                      <span className="pr-what-next__num">{i + 1}</span>
                      <span>{s}</span>
                    </div>
                  ))}
                </div>
              </div>

              <form className="pr-submit-form" onSubmit={handleSubmit}>
                <input
                  type="text"
                  name="website"
                  value={website}
                  onChange={(e) => setWebsite(e.target.value)}
                  tabIndex={-1}
                  autoComplete="off"
                  aria-hidden="true"
                  style={{ position: 'absolute', left: '-10000px', width: 1, height: 1, opacity: 0 }}
                />
                <div className="pr-submit-form__consent">
                <label className={`pr-consent pr-consent--terms ${errors.terms ? 'pr-consent--err' : ''}`}>
                  <input
                    type="checkbox"
                    checked={form.agreedToTerms}
                    onChange={(e) => { set('agreedToTerms', e.target.checked); setErrors((prev) => ({ ...prev, terms: '' })) }}
                  />
                  <span>
                    <strong>Terms &amp; conditions</strong>
                    <em>I confirm all information is accurate and agree to AVA Health's{' '}
                      <a href="/terms" target="_blank">Terms of Service</a> and{' '}
                      <a href="/privacy" target="_blank">Privacy Policy</a>.
                    </em>
                  </span>
                </label>
                {errors.terms && <p className="pr-field__err">{errors.terms}</p>}
                </div>
                <TurnstileChallenge className="pr-submit-form__verification" action="professional_register" onToken={setChallengeToken} resetKey={challengeResetKey} />
                {submitError && <p className="pr-submit-error">{submitError}</p>}
                <button type="submit" className="pr-submit-btn" disabled={submitting || (challengeRequired && !challengeToken)}>
                  {submitting
                    ? <><span className="pr-spinner" />Submitting application…</>
                    : <>Submit application<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" width="15" height="15"><path d="M3 8h10M9 4l4 4-4 4" strokeLinecap="round" strokeLinejoin="round"/></svg></>
                  }
                </button>
              </form>
            </div>
          </div>
        )}
      </div>

      {/* ── Bottom Navigation ────────────────────── */}
      <div className={`pr-bottom-nav${currentStep === 1 && !type ? ' pr-bottom-nav--hidden' : ''}`}>
        <div className="pr-bottom-nav__inner">
          <button
            type="button"
            className="pr-nav-back"
            onClick={goBack}
            disabled={currentStep === 1}
          >
            <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" width="15" height="15">
              <path d="M13 8H3M7 4l-4 4 4 4" strokeLinecap="round" strokeLinejoin="round"/>
            </svg>
            Back
          </button>

          <span className="pr-nav-step-label">
            <span className="pr-nav-step-label__num">{currentStep}</span>
            <span>/ {TOTAL_STEPS}</span>
            <span className="pr-nav-step-label__name">{STEPS[currentStep - 1]}</span>
          </span>

          {currentStep < TOTAL_STEPS ? (
            <button type="button" className="pr-nav-next" onClick={goNext}>
              Continue
              <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" width="15" height="15">
                <path d="M3 8h10M9 4l4 4-4 4" strokeLinecap="round" strokeLinejoin="round"/>
              </svg>
            </button>
          ) : (
            <span className="pr-nav-next pr-nav-next--ghost" aria-hidden />
          )}
        </div>
      </div>
    </div>
  )
}

export default ProfessionalRegisterPage
