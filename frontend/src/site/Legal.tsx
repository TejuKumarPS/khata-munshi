import type { ReactNode } from 'react'

function Page({ title, children }: { title: string; children: ReactNode }) {
  return <article className="legal"><h1>{title}</h1>{children}</article>
}

export function Privacy() {
  return (
    <Page title="Privacy">
      <h2>What we keep</h2>
      <p>The customers you add, the entries you confirm, and the words we heard for each entry. These make up your khata.</p>
      <h2>Your voice</h2>
      <p>A recording starts only when you tap the mic. It is sent to our servers to be turned into text, and is deleted after one day.</p>
      <h2>The AI assistant</h2>
      <p>To understand you, the assistant passes your words, and the names, descriptions and balances in your khata, to the AI services we use. It cannot save anything by itself.</p>
      <h2>Your customers</h2>
      <p>We store a name, a short description that you write, and a phone number if you choose to add one. Reminders open in your own WhatsApp, where you choose who receives them.</p>
      <h2>On your phone</h2>
      <p>Snoozed reminders, and the day you last reminded someone, are remembered only in this browser. Clearing your browser data removes them.</p>
      <h2>Sharing</h2>
      <p>We do not sell your data or show you advertisements.</p>
    </Page>
  )
}

export function Terms() {
  return (
    <Page title="Terms">
      <h2>What Khata Munshi is</h2>
      <p>A notebook for credit between you and your customers. It does not move money, collect payments or give loans.</p>
      <h2>Checking entries</h2>
      <p>Speech can be misheard. Please check the name and amount before you confirm, because a confirmed entry becomes part of your khata.</p>
      <h2>Reminders</h2>
      <p>You send reminders yourself, from your own WhatsApp. Please send them only to people who owe you, and politely.</p>
      <h2>The sample shop</h2>
      <p>The sample shop and its customers are made up. Resetting it clears any entries you added.</p>
      <h2>Cost</h2>
      <p>Khata Munshi is free to use today. If that changes, you will hear about it before you are charged anything.</p>
    </Page>
  )
}
