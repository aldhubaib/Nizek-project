import type { ReactNode } from "react";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Privacy policy — NizekOS",
  description: "What NizekOS collects, and why.",
};

export default function PrivacyPage() {
  return (
    <main className="mx-auto flex min-h-full w-full max-w-2xl flex-col gap-l px-app py-xl">
      <header className="flex flex-col gap-s">
        <h1 className="text-m font-medium text-foreground">Privacy policy</h1>
        <p className="text-s text-muted-foreground">NizekOS · 30 November 2026</p>
      </header>

      <Section title="Who this is for">
        NizekOS is the Nizek chat app for people Nizek has added: employees, clients, and
        other invited accounts. An email does not have to be a @nizek.com address. You sign
        in with Google, and the app only opens for an account that already exists in the
        Nizek panel. Nizek operates the app. Questions go to{" "}
        <a className="text-primary" href="mailto:hello@nizek.com">
          hello@nizek.com
        </a>
        .
      </Section>

      <Section title="What we collect">
        <ul className="flex list-disc flex-col gap-s ps-l">
          <li>Your name, email address, and profile photo from the Google account you use to sign in.</li>
          <li>Messages, photos, videos, voice notes, and files you send or receive in chats you belong to.</li>
          <li>A push token and a device id for this phone, so we can deliver message notifications and update the badge.</li>
          <li>
            If crash reporting is turned on for that build, a crash report: the error, the device model, and the OS
            version. We do not collect an advertising id.
          </li>
        </ul>
      </Section>

      <Section title="Why">
        We use this to run the chats, show you the right conversations, and notify this phone. We do not sell your
        information, and we do not use it for advertising.
      </Section>

      <Section title="Who else handles it">
        Google signs you in. The app and its messages are hosted for Nizek. Apple or Google delivers the install and,
        through their push services, the notification. People in a chat can see what you send there. Nizek staff who
        administer the panel can manage accounts and membership.
      </Section>

      <Section title="How long we keep it">
        Messages and files stay in the chat until someone allowed to delete them removes them, or until Nizek closes
        the account. Signing out of the app on this phone removes the session on this phone. It does not delete the
        account. To close an account, ask the person who invited you, or email hello@nizek.com.
      </Section>

      <Section title="Children">
        NizekOS is not directed at children. You need an account Nizek created for you.
      </Section>
    </main>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-s">
      <h2 className="text-s font-medium text-foreground">{title}</h2>
      <div className="text-s leading-relaxed text-muted-foreground">{children}</div>
    </section>
  );
}
