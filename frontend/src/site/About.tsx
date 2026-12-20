import '../styles/app.css'
import { Link } from 'react-router'
import { Picture } from '../ui/Picture'
import { Snow } from '../ui/Snow'
import { Rise } from './Rise'
import { Tale } from './Tale'

const BUILT = [
  ['You speak', 'In Hindi, English or both, even two customers in one sentence. It asks when something is missing.'],
  ['It keeps the khata', 'It reads each entry back, saves it after your haan, and answers “who owes me the most?”'],
  ['It helps you collect', 'It shows who is late, and writes a polite WhatsApp message for you to send.'],
] as const

const SAFE = [
  ['The AI only proposes', 'It listens and suggests an entry. It has no way to write in the khata.'],
  ['Code checks it', 'The customer must be in your shop, and the amount must be one you said. If not, the app asks you.'],
  ['Balances come from the database', 'They are added up from your entries. The AI never works out or guesses a balance.'],
  ['You say haan', 'Say it, or tap Confirm. Nothing is saved without it, and a cancelled entry stays where you can see it.'],
] as const

const AWS = [
  ['The app', 'Amplify', 'Builds it and puts it online.'],
  ['Login', 'Cognito', 'Accounts and passwords. Each shop sees only its own khata.'],
  ['Requests', 'API Gateway, 2 Lambdas', 'One Lambda understands speech, the other keeps the khata.'],
  ['Khata', 'DynamoDB', 'Saves the entry and the new balance together.'],
  ['Voice', 'Transcribe, S3, Polly', 'Hears you, deletes the clips after one day, and reads entries aloud.'],
  ['Every day', 'EventBridge, CloudWatch, SNS', 'Reminders at 9 am, the day’s total at 9 pm, and an email to us if something fails.'],
] as const

const CREDITS = [
  ['Characters and shop pictures', 'Made by us with Google Gemini.'],
  ['Fonts', 'Plus Jakarta Sans, Instrument Serif, Yatra One and Kalam, under the SIL Open Font License.'],
  ['Icons', 'Phosphor Icons, under the MIT licence. The AWS icons in the diagram belong to Amazon Web Services.'],
  ['Our code', 'Open source, under the MIT licence.'],
] as const

export function About() {
  return (
    <>
      <Tale />

      <section id="team" className="makers on-red lines">
        <Snow />
        <Rise className="makers-text">
          <h2>Team Winter Stack</h2>
          <p>Khata Munshi is designed and built by Vinayak, Tejukumar and Tejaswi.</p>
          <div className="makers-do">
            <Link to="/" className="btn btn-white">
              See how it helps
            </Link>
            <Link to="/contact" className="btn btn-glass glass clear">
              Contact us
            </Link>
          </div>
        </Rise>
        <div className="makers-scene" aria-hidden="true">
          <Picture className="makers-street" name="street" alt="" width={1600} height={548} sizes="(min-width: 800px) 90vw, 180vw" />
          <div className="shopfront">
            <Picture name="store-front" alt="" width={1526} height={1200} sizes="(min-width: 800px) 46vw, 108vw" />
            <p className="sign">Vinayak, Tejukumar & Tejaswi</p>
          </div>
          <Picture className="makers-sacks" name="sacks" alt="" width={1600} height={590} sizes="(min-width: 800px) 24vw, 50vw" />
        </div>
      </section>

      <section id="built" className="beliefs slide">
        <Rise className="beliefs-art">
          <Picture name="sharma-chai" alt="Sharma ji on a stool, drinking chai and looking at his phone" width={702} height={1200} sizes="(min-width: 800px) 28vw, 50vw" />
        </Rise>
        <div>
          <h2>What we built</h2>
          <ul>
            {BUILT.map(([title, text], i) => (
              <li key={title}>
                <Rise i={i}>
                  <h3>{title}</h3>
                  <p>{text}</p>
                </Rise>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section id="safe" className="safe on-red lines">
        <div className="safe-in">
          <Rise>
            <h2>Safe by design</h2>
            <p className="lead">A khata is about money and trust, so the AI is never left alone with it.</p>
          </Rise>
          <dl>
            {SAFE.map(([title, text], i) => (
              <Rise key={title} i={i}>
                <dt>{title}</dt>
                <dd>{text}</dd>
              </Rise>
            ))}
          </dl>
        </div>
      </section>

      <section id="aws" className="aws slide">
        <Rise>
          <h2>Built on AWS</h2>
          <p className="lead">There are no servers to look after. Almost all of it runs in the Mumbai region.</p>
        </Rise>
        <Rise className="aws-map">
          {/* On a phone the diagram keeps a readable size and moves sideways. */}
          <div tabIndex={0} role="group" aria-label="Architecture diagram">
            <Picture
              name="architecture" width={1800} height={990} sizes="(min-width: 800px) 1200px, 860px"
              alt="The browser app uses Amplify, Cognito and API Gateway. Two Lambdas use Transcribe, S3, DynamoDB and Polly. EventBridge starts the daily jobs, and CloudWatch and SNS report errors. Groq and Gemini are outside AWS."
            />
          </div>
        </Rise>
        <dl>
          {AWS.map(([job, service, text], i) => (
            <Rise key={job} i={i % 3}>
              <dt>
                {job}: <b>{service}</b>
              </dt>
              <dd>{text}</dd>
            </Rise>
          ))}
        </dl>
      </section>

      <section id="credits" className="quick">
        <Rise>
          <h2>Credits</h2>
        </Rise>
        <dl>
          {CREDITS.map(([title, text], i) => (
            <Rise key={title} i={i % 2}>
              <dt>{title}</dt>
              <dd>{text}</dd>
            </Rise>
          ))}
        </dl>
      </section>
    </>
  )
}
