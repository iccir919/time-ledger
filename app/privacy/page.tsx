import type { Metadata } from "next";
import Link from "next/link";
import { LegalPage, LegalSection } from "@/components/legal";
import PublicPage from "@/components/public-page";
import { APP_NAME, CONTACT_EMAIL, PRIVACY_UPDATED } from "@/lib/site";

export const metadata: Metadata = {
  title: `Privacy policy · ${APP_NAME}`,
};

// The privacy policy. Keep it matching what the code actually does: if what's read, stored or
// shared changes, update this page and PRIVACY_UPDATED in lib/site.ts.
export default function PrivacyPage() {
  const email = <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>;

  return (
    <PublicPage>
      <LegalPage title="Privacy policy" updated={PRIVACY_UPDATED}>
        <p>
          {APP_NAME} helps you budget your time: it reads your Google Calendar to count where your hours went, and
          lets you set weekly goals and plan your days. This page explains what it reads, what it stores, and what it
          never does. {APP_NAME} is run by Neil Ricci, an individual developer in California. Questions go to {email}.
        </p>

        <LegalSection title="What it reads from Google">
          <p>When you sign in with Google, you&apos;re asked for two permissions:</p>
          <ul>
            <li>
              <strong>See your calendars and events</strong> (read only). {APP_NAME} lists your calendars so you can
              choose which ones count. For the calendars you choose, it reads each event&apos;s title, start and end
              time, whether it was cancelled, and whether you declined it, so declined events don&apos;t count. It
              doesn&apos;t store descriptions, locations, guest lists or attachments.
            </li>
            <li>
              <strong>Manage calendars it creates</strong>. Only if you ask, {APP_NAME} creates two calendars in your
              Google account, Plan and Log, and adds, changes or deletes events in those two. It can&apos;t change any
              other calendar.
            </li>
          </ul>
          <p>Signing in also shares your name, email address and Google account ID, which identify your account.</p>
        </LegalSection>

        <LegalSection title="What it stores">
          <ul>
            <li>Your account: email address, name and Google account ID.</li>
            <li>
              The calendars you chose to count, and a copy of their events (title, start and end time) from the week
              you added each one.
            </li>
            <li>What you create in the app: categories, goals and limits, daily plans and settings.</li>
            <li>
              A Google access token and refresh token, so the app can sync your calendars when you&apos;re not on the
              page. These are kept on the server and are never sent to your browser.
            </li>
          </ul>
        </LegalSection>

        <LegalSection title="How it's used">
          <p>
            Your data is used only to show you your own time: to sync your calendars, sort events into your categories,
            and draw your days, weeks and months. Nobody else sees it, and no one reads it, except when you ask for help
            and give permission, or when the law requires it.
          </p>
        </LegalSection>

        <LegalSection title="What it never does">
          <ul>
            <li>It never sells your data or shares it with advertisers.</li>
            <li>It shows no ads and uses no ad or analytics trackers.</li>
            <li>It never uses your data to train AI or machine learning models.</li>
          </ul>
        </LegalSection>

        <LegalSection title="Google API Services User Data Policy">
          <p>
            {APP_NAME}&apos;s use and transfer of information received from Google APIs to any other app will adhere
            to the{" "}
            <a href="https://developers.google.com/terms/api-services-user-data-policy" target="_blank" rel="noreferrer">
              Google API Services User Data Policy
            </a>
            , including the Limited Use requirements.
          </p>
        </LegalSection>

        <LegalSection title="Services it runs on">
          <p>Two companies process data on {APP_NAME}&apos;s behalf, only to run the app:</p>
          <ul>
            <li>
              <strong>Supabase</strong>, for the database and sign-in.
            </li>
            <li>
              <strong>Vercel</strong>, which hosts the website.
            </li>
          </ul>
          <p>Neither may use your data for its own purposes.</p>
        </LegalSection>

        <LegalSection title="Cookies">
          <p>
            {APP_NAME} uses only the cookies that keep you signed in. There are no advertising or tracking cookies.
          </p>
        </LegalSection>

        <LegalSection title="Keeping and deleting your data">
          <ul>
            <li>Your data is kept for as long as you have an account.</li>
            <li>When you stop counting a calendar, its copied events are deleted.</li>
            <li>
              You can delete your account at any time in Settings. That deletes everything stored for you right away
              and removes {APP_NAME}&apos;s access to your Google account. Copies in the database provider&apos;s
              backups are removed as those backups expire. Calendars in your Google account, including Plan and Log,
              stay as they are.
            </li>
            <li>
              You can also remove {APP_NAME}&apos;s access at any time from{" "}
              <a href="https://myaccount.google.com/connections" target="_blank" rel="noreferrer">
                your Google account
              </a>
              . Syncing stops, and you can reconnect by signing in again.
            </li>
          </ul>
        </LegalSection>

        <LegalSection title="Security">
          <p>
            Data is sent over encrypted connections (HTTPS). Each account can only read its own data, and Google tokens
            can only be read by the server. No system is perfectly secure, but care is taken to keep yours safe.
          </p>
        </LegalSection>

        <LegalSection title="Children">
          <p>{APP_NAME} isn&apos;t meant for children under 13 and doesn&apos;t knowingly collect their data.</p>
        </LegalSection>

        <LegalSection title="Changes to this policy">
          <p>
            If this policy changes, the date at the top changes too. If a change affects how your data is used, you&apos;ll
            be told in the app before it takes effect.
          </p>
        </LegalSection>

        <LegalSection title="Contact">
          <p>
            Questions or requests about your data: {email}. See also the <Link href="/terms">terms of use</Link>.
          </p>
        </LegalSection>
      </LegalPage>
    </PublicPage>
  );
}
