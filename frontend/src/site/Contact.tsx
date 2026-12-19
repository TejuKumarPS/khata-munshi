import { CheckIcon, CopyIcon, EnvelopeSimpleIcon } from '@phosphor-icons/react'
import { useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { Picture } from '../ui/Picture'
import { Rise } from './Rise'

const EMAIL = 'khatamunshi@gmail.com'
const TOPICS = ['A question', 'Something is not working', 'An idea', 'My account or data']

const ANSWERS = [
  ['How do I start?', 'Create an account with your email and add your customers as you talk. There is nothing to install.'],
  ['I forgot my password.', 'Tap “Forgot password?” on the login page. We email you a code to set a new one.'],
  ['It heard the wrong name or amount.', 'Nothing is saved until you say yes. You can also change or cancel the last entry afterwards.'],
  ['Who can see my khata?', 'It opens only with your login. We do not sell your data or show advertisements.'],
] as const

function Copy({ text, children }: { text: string; children: string }) {
  const [done, setDone] = useState(false)
  return (
    <button
      type="button" className="copy"
      onClick={() => {
        navigator.clipboard?.writeText(text).then(() => {
          setDone(true)
          setTimeout(() => setDone(false), 2000)
        }, () => {})
      }}
    >
      {done ? <CheckIcon size={18} weight="bold" /> : <CopyIcon size={18} />}
      <span aria-live="polite">{done ? 'Copied' : children}</span>
    </button>
  )
}

/** There is no server for messages. The form writes the email, and the visitor sends it from their own address. */
function Ask() {
  const [topic, setTopic] = useState(TOPICS[0]!)
  const [name, setName] = useState('')
  const [question, setQuestion] = useState('')
  const [missing, setMissing] = useState(false)
  const [opened, setOpened] = useState(false)

  const subject = `Khata Munshi: ${topic}`
  const body = `${question.trim()}${name.trim() ? `\n\n${name.trim()}` : ''}`
  const send = (e: FormEvent) => {
    e.preventDefault()
    if (!question.trim()) {
      setMissing(true)
      document.getElementById('question')?.focus()
      return
    }
    window.location.href = `mailto:${EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
    setOpened(true)
  }

  return (
    <form className="ask" onSubmit={send} noValidate>
      <h2>Ask us anything</h2>
      <div className="field">
        <label htmlFor="topic">What is it about?</label>
        <select id="topic" value={topic} onChange={(e) => setTopic(e.target.value)}>
          {TOPICS.map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
      </div>
      <div className="field">
        <label htmlFor="name">Your name (optional)</label>
        <input id="name" autoComplete="name" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
      </div>
      <div className="field">
        <label htmlFor="question">Your question</label>
        <textarea
          id="question" rows={5} maxLength={1000} value={question} aria-invalid={missing} aria-describedby={missing ? 'question-missing' : undefined}
          onChange={(e) => {
            setQuestion(e.target.value)
            setMissing(false)
          }}
        />
        {missing && <p id="question-missing" className="wrong">Write your question first.</p>}
      </div>
      <button type="submit" className="btn btn-main wide">
        Write the email
      </button>
      <div role="status">
        {opened ? (
          <div className="ask-next">
            <p>Your email app should be open now, with your question in it. Press send there.</p>
            <p>
              Nothing opened?{' '}
              <a
                href={`https://mail.google.com/mail/?view=cm&to=${EMAIL}&su=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`}
                target="_blank" rel="noreferrer"
              >
                Open it in Gmail
              </a>
            </p>
          </div>
        ) : (
          <p className="ask-note">This opens your email app with your question filled in. We reply to the address you send it from.</p>
        )}
      </div>
    </form>
  )
}

export function Contact() {
  return (
    <>
      <section className="write on-red lines">
        <div className="write-in">
          <div className="write-text">
            <h1>Contact us</h1>
            <p>Stuck somewhere, or want to know something before you start? Send us your question.</p>
            <div className="write-mail">
              <EnvelopeSimpleIcon size={26} />
              <p>
                <span>Email</span>
                <a href={`mailto:${EMAIL}`}>{EMAIL}</a>
              </p>
              <Copy text={EMAIL}>Copy</Copy>
            </div>
          </div>
          <div className="write-art">
            <Picture name="pinky" alt="" width={819} height={1200} sizes="(min-width: 800px) 26vw, 60vw" eager />
          </div>
          <Ask />
        </div>
      </section>
      <section className="quick">
        <h2>Quick answers</h2>
        <dl>
          {ANSWERS.map(([q, a], i) => (
            <Rise key={q} i={i}>
              <dt>{q}</dt>
              <dd>{a}</dd>
            </Rise>
          ))}
        </dl>
        <Link className="btn btn-soft" to="/?s=faq">
          See all questions
        </Link>
      </section>
    </>
  )
}
