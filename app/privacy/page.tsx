import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Privacy Policy · Splitzy AI (Expense Tracker)",
  description:
    "Privacy policy for the Splitzy AI expense tracker: what we collect, how the AI features use it, who can see it, and how to delete it.",
};

const UPDATED = "January 1, 2027";
const CONTACT = "pmohit645@gmail.com";

export default function PrivacyPolicyPage() {
  return (
    <div className="mx-auto max-w-3xl px-2 py-10">
      <h1 className="text-3xl font-bold tracking-tight text-zinc-100">
        Privacy Policy
      </h1>
      <p className="mt-2 text-sm text-zinc-500">
        Splitzy AI: Expense Tracker (part of AI Playground) · Last updated{" "}
        {UPDATED}
      </p>

      <div className="mt-8 flex flex-col gap-8 text-sm leading-relaxed text-zinc-300">
        <section>
          <p>
            This policy explains what Splitzy AI (the &ldquo;App&rdquo;),
            operated by Mohit Patel (&ldquo;we&rdquo;, &ldquo;us&rdquo;),
            collects when you use the Android app or the web app, how we use
            it, and the choices you have. By using the App you agree to this
            policy.
          </p>
        </section>

        <Section title="Information we collect">
          <ul className="ml-5 list-disc space-y-1.5">
            <li>
              <b>Account.</b> Your name, email address and password. The
              password is stored only as a secure hash, never in plain text.
              A profile photo, if you add one.
            </li>
            <li>
              <b>Money records you enter.</b> Expenses and income, accounts
              and transfers, budgets, savings goals, recurring bills,
              warranties, money notes (who you lent to or borrowed from, how
              much and when) and to-dos.
            </li>
            <li>
              <b>Groups.</b> Groups you create or join, their members&rsquo;
              names and email addresses, guests you add by name, how each
              expense is split, payments recorded between members, and a
              history of changes in the group.
            </li>
            <li>
              <b>UPI ID (optional).</b> If you add one in Settings, it is
              shown only to group members who owe you money, so they can pay
              you.
            </li>
            <li>
              <b>Receipts and payment screenshots.</b> When you scan or share
              one, the image is sent to Google&rsquo;s Gemini API to read the
              details. We store the details it reads (shop or payee, amount,
              date, items, taxes and charges), not the image.
            </li>
            <li>
              <b>Text you give to quick add.</b> What you type, paste, dictate
              or share into the AI box, such as &ldquo;dinner 1200 with
              Rahul&rdquo; or a bank message you paste.
            </li>
            <li>
              <b>Coach chats.</b> Your questions to the coach and its replies.
              Your 30 most recent chats are saved so you can reopen them.
            </li>
            <li>
              <b>Notifications.</b> A push token for your phone, or a push
              subscription for your browser, if you turn notifications on.
              Also your device&rsquo;s time zone setting, so the weekly
              check-in arrives on your own Monday.
            </li>
            <li>
              <b>Error reports.</b> If the App hits an error, it sends us the
              error message and technical trace, the app version, your device
              type (Android, iOS or web), the screen you were on and your
              account ID. These are deleted after 30 days.
            </li>
            <li>
              <b>AI usage counts.</b> Which AI feature you used, when, and
              whether it worked, so we can apply the monthly limit. This does
              not include what you asked.
            </li>
            <li>
              <b>Sign-in token.</b> Kept on your device (secure storage on
              phones, browser storage on the web) to keep you signed in.
            </li>
          </ul>
          <p className="mt-3">
            We do <b>not</b> collect your contacts or your precise location,
            and the App contains no advertising trackers. The Android app has
            no analytics. The web app counts page views with Vercel Web
            Analytics, which records an approximate location (see
            Third-party services). The App does not read your SMS inbox: it
            only sees a message when you paste or share it yourself.
          </p>
        </Section>

        <Section title="Permissions on your device">
          <ul className="ml-5 list-disc space-y-1.5">
            <li>
              <b>Camera and photos.</b> Only when you scan a receipt or pick a
              screenshot.
            </li>
            <li>
              <b>Microphone.</b> Only while you are using voice entry. Your
              device&rsquo;s own speech service (from Google or Apple, or your
              browser&rsquo;s) turns your speech into text. We receive the
              text, never the audio, and we do not record or store your voice.
            </li>
            <li>
              <b>Notifications.</b> For expense, payment, bill and budget
              alerts, and the weekly check-in. You can turn them off.
            </li>
            <li>
              <b>Face or fingerprint unlock.</b> App lock is handled entirely
              by your phone or browser. On the web it saves a passkey on your
              device. We never see or store biometric data.
            </li>
            <li>
              <b>Clipboard.</b> Read only when you tap Paste.
            </li>
          </ul>
        </Section>

        <Section title="How the AI features use your data">
          <p>
            The AI features are powered by Google&rsquo;s Gemini API. They are
            optional: you can add every expense by hand and never open the
            coach. When you do use them, this is what is sent to Google:
          </p>
          <ul className="ml-5 mt-2 list-disc space-y-1.5">
            <li>
              <b>Scan.</b> The receipt or payment screenshot.
            </li>
            <li>
              <b>Quick add.</b> The text you entered, plus the names of your
              groups and their members so it can match &ldquo;with
              Rahul&rdquo; to the right person.
            </li>
            <li>
              <b>Coach.</b> Your question, the earlier messages in that chat,
              and a summary of the records needed to answer it: totals,
              categories, budgets, goals, recurring bills, balances, and the
              descriptions and amounts of matching expenses.
            </li>
            <li>
              <b>Weekly check-in.</b> Your category totals for the last two
              weeks. No descriptions or names.
            </li>
          </ul>
          <p className="mt-3">
            Before sending text, we remove email addresses, phone numbers,
            UPI IDs and bank account, card and reference numbers that we can
            detect. Images are sent as they are, so crop out anything you
            would rather not share. We never send your email address or
            password.
          </p>
          <p className="mt-3">
            <b>Please note:</b> we currently use the free tier of the Gemini
            API. Under Google&rsquo;s terms for that tier, Google may use the
            content sent to it and the responses to provide, improve and
            develop its products, and human reviewers may read it after
            Google separates it from our account. For that reason, avoid
            putting sensitive information into the AI features.
          </p>
          <p className="mt-3">
            AI can make mistakes. Check what quick add and scan fill in before
            you save, and treat the coach&rsquo;s replies as a helpful summary,
            not financial advice. The coach never changes your data by
            itself: anything it proposes is saved only when you tap Confirm.
          </p>
        </Section>

        <Section title="How we use your information">
          <ul className="ml-5 list-disc space-y-1.5">
            <li>To create your account and keep you signed in.</li>
            <li>
              To store, show and report on your personal and group money
              records, and work out who owes whom.
            </li>
            <li>To run the AI features described above when you use them.</li>
            <li>
              To send notifications you have turned on, and emails needed for
              your account (verification and password reset codes).
            </li>
            <li>To find and fix errors, and keep the service secure.</li>
          </ul>
          <p className="mt-3">
            We do <b>not</b> sell your personal information, and we do not use
            it for advertising.
          </p>
        </Section>

        <Section title="Who can see your data">
          <ul className="ml-5 list-disc space-y-1.5">
            <li>
              <b>Group members</b> can see your name and email address, the
              expenses and payments in that group, and what you owe or are
              owed there. They cannot see your personal expenses.
            </li>
            <li>
              <b>Someone you link a money note to</b> can see that note.
            </li>
            <li>
              <b>Anyone with a group&rsquo;s share link</b>, if you turn one
              on, can see members&rsquo; names and balances for that group,
              without email addresses. You can turn the link off at any time.
            </li>
          </ul>
        </Section>

        <Section title="Third-party services">
          <p>We rely on these providers to run the App:</p>
          <ul className="ml-5 mt-2 list-disc space-y-1.5">
            <li>
              <b>Google Gemini API</b> for the AI features, as described
              above.
            </li>
            <li>
              <b>MongoDB Atlas</b> stores your account and money records.
            </li>
            <li>
              <b>Vercel</b> hosts the web app and the servers the Android app
              talks to. On the web app, Vercel Web Analytics counts page
              views without third-party cookies and without identifying you:
              for each view it records the page&rsquo;s address (we remove
              anything after a &ldquo;?&rdquo; and the id in share links), the
              site you came from, an approximate location, and your browser,
              operating system and device type.
            </li>
            <li>
              <b>Resend</b> delivers verification and password reset emails.
            </li>
            <li>
              <b>Expo, Google and Apple push services</b>, and your
              browser&rsquo;s push service, deliver notifications.
            </li>
            <li>
              <b>Cloudinary</b> stores your profile photo, if you add one.
            </li>
            <li>
              <b>Frankfurter</b> provides currency exchange rates. Only
              currency codes are sent, nothing about you.
            </li>
          </ul>
          <p className="mt-3">
            These providers process data only as needed to deliver their part
            of the service, under their own terms.
          </p>
        </Section>

        <Section title="Data security">
          <p>
            All traffic between the App and our servers is encrypted in
            transit using HTTPS. Passwords are hashed with bcrypt and are
            never stored or sent in plain text. Access to your data requires
            a valid sign-in token tied to your account, and you can add a
            face or fingerprint lock in Settings.
          </p>
        </Section>

        <Section title="Keeping and deleting your data">
          <p>
            We keep your data while your account is active. You can delete
            individual expenses, groups, notes and coach chats in the App at
            any time.
          </p>
          <p className="mt-3">
            To delete everything, open <b>Settings</b> and choose{" "}
            <b>Delete account</b>. This removes your account, personal
            records, coach chats, notification subscriptions, error reports
            and profile photo straight away. Groups you created pass to
            another member, or are deleted if you were the only one. Expenses
            you added to a shared group stay visible to its other members so
            their balances remain correct. See{" "}
            <Link className="text-brand-400 underline" href="/delete-account">
              how to delete your data
            </Link>{" "}
            for the details, or to ask us by email.
          </p>
          <p className="mt-3">
            Some records expire without any action from you: error reports
            after 30 days and weekly check-ins after about six months.
          </p>
        </Section>

        <Section title="Children's privacy">
          <p>
            The App is not directed to children under 13, and we do not
            knowingly collect personal information from children under 13.
          </p>
        </Section>

        <Section title="Changes to this policy">
          <p>
            We may update this policy from time to time. When we do, we change
            the &ldquo;Last updated&rdquo; date at the top of this page.
          </p>
        </Section>

        <Section title="Contact us">
          <p>
            For any questions about this policy or your data, contact us at{" "}
            <a className="text-brand-400 underline" href={`mailto:${CONTACT}`}>
              {CONTACT}
            </a>
            .
          </p>
        </Section>
      </div>
    </div>
  );
}

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section>
      <h2 className="mb-2 text-lg font-semibold text-zinc-100">{title}</h2>
      {children}
    </section>
  );
}
