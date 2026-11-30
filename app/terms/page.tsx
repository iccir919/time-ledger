import type { Metadata } from "next";
import Link from "next/link";
import { LegalPage, LegalSection } from "@/components/legal";
import PublicPage from "@/components/public-page";
import { APP_NAME, CONTACT_EMAIL, TERMS_UPDATED } from "@/lib/site";

export const metadata: Metadata = {
  title: `Terms of use · ${APP_NAME}`,
};

// The terms of use: short and plain. If they change, update TERMS_UPDATED in lib/site.ts.
export default function TermsPage() {
  const email = <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>;

  return (
    <PublicPage>
      <LegalPage title="Terms of use" updated={TERMS_UPDATED}>
        <p>
          These terms cover your use of {APP_NAME}, run by Neil Ricci. By signing in, you agree to them. If you
          don&apos;t agree, please don&apos;t use the app.
        </p>

        <LegalSection title="Your account">
          <p>
            You sign in with your Google account and are responsible for what happens under it. You need to be at least
            13 years old to use {APP_NAME}.
          </p>
        </LegalSection>

        <LegalSection title="Your data">
          <p>
            Your calendar data and everything you create in {APP_NAME} stay yours. You give {APP_NAME} permission to
            store and process it only to run the app for you, as described in the{" "}
            <Link href="/privacy">privacy policy</Link>. You can delete your account and data at any time in Settings.
          </p>
        </LegalSection>

        <LegalSection title="Fair use">
          <p>Please don&apos;t:</p>
          <ul>
            <li>try to get into other people&apos;s accounts or data;</li>
            <li>disrupt the service, or overload it on purpose;</li>
            <li>use it to break the law.</li>
          </ul>
          <p>Accounts that do these things may be suspended or closed.</p>
        </LegalSection>

        <LegalSection title="The service">
          <p>
            {APP_NAME} is a small, independent app and is provided &quot;as is&quot;, without warranties of any kind.
            Features may change, and the service may sometimes be unavailable. Hours and totals are worked out from
            your calendar and may not be exact, so don&apos;t rely on them for billing, payroll or anything where
            precision matters.
          </p>
        </LegalSection>

        <LegalSection title="Limits on liability">
          <p>
            To the extent the law allows, {APP_NAME} and Neil Ricci aren&apos;t liable for indirect or consequential
            losses, or for lost data, arising from your use of the app.
          </p>
        </LegalSection>

        <LegalSection title="Ending">
          <p>
            You can stop using {APP_NAME} and delete your account at any time. If the service ever shuts down,
            you&apos;ll be told in advance where possible.
          </p>
        </LegalSection>

        <LegalSection title="Changes">
          <p>
            If these terms change, the date at the top changes too. Continuing to use {APP_NAME} after a change means
            you accept the new terms.
          </p>
        </LegalSection>

        <LegalSection title="Law">
          <p>These terms are governed by the laws of the State of California, United States.</p>
        </LegalSection>

        <LegalSection title="Contact">
          <p>Questions about these terms: {email}.</p>
        </LegalSection>
      </LegalPage>
    </PublicPage>
  );
}
