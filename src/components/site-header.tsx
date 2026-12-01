"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { SignInButton, SignUpButton, UserButton, useAuth } from "@clerk/nextjs";
import { APP_NAME } from "@/lib/config";
import { knownSignedOut } from "@/lib/auth-hint";
import { hasLocalDemo } from "@/lib/local/demo";
import { START_TOUR_EVENT, helpHref } from "@/lib/tour";
import { useI18n } from "@/i18n/client";
import { LanguageSelect, LocaleSync } from "./language-select";
import { hitArea } from "./ui";

/** Help, Sign in, and My shelf: quiet text buttons, a little narrower on phones, with a 44 px tap area there. */
const headerLink = `rounded-pill px-1.5 py-1.5 font-semibold whitespace-nowrap text-ink hover:underline sm:px-2 ${hitArea}`;

function Bar({ children }: { children?: ReactNode }) {
  return (
    <header className="bg-wall">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-3 gap-y-2 px-4 pt-5 pb-2 sm:px-6">
        <Link href="/" className="font-display text-brand tracking-[0.3px] text-ink">
          {APP_NAME}
        </Link>
        {children}
      </div>
    </header>
  );
}

/** The app bar while the language is being read: the brand alone, same height. */
export function SiteHeaderFallback() {
  return (
    <Bar>
      <span className="h-9" aria-hidden />
    </Bar>
  );
}

/** App bar: the brand on the left; on the right the language selector, Help (the guided tour), "My shelf", and the account. Signing in never blocks the app. */
export function SiteHeader() {
  const { isLoaded, isSignedIn } = useAuth();
  const { t } = useI18n();
  const pathname = usePathname();
  // The tour runs where the person is (the app, a shared shelf); from the landing page it runs on the app.
  const showHelp = () => {
    // Before Clerk loads, Clerk's cookie can already tell a visitor who isn't signed in.
    const signedOut = isLoaded ? !isSignedIn : knownSignedOut(document.cookie);
    const href = helpHref(pathname, { signedOut, hasLocalDemo: hasLocalDemo() });
    // A full page load: Next may still keep an /app visited earlier in this tab, which reads ?start=demo only when it starts.
    if (href) window.location.assign(href);
    else window.dispatchEvent(new Event(START_TOUR_EVENT));
  };

  return (
    <Bar>
      {/* On a small phone the nav may take two lines; each control keeps its label on one. */}
      <nav className="flex flex-wrap items-center gap-2 text-[15px] sm:gap-3" aria-label={t("header.account")}>
        <LanguageSelect />
        <LocaleSync />
        <button
          type="button"
          onClick={showHelp}
          data-tour="help"
          aria-label={t("header.helpLabel")}
          className={headerLink}
        >
          {t("header.help")}
        </button>
        {isLoaded && isSignedIn ? (
          <>
            <Link href="/app" className={headerLink}>
              {t("header.myShelf")}
            </Link>
            <UserButton />
          </>
        ) : isLoaded ? (
          <>
            <SignInButton mode="modal">
              <button type="button" className={headerLink}>
                {t("header.signIn")}
              </button>
            </SignInButton>
            <SignUpButton mode="modal">
              <button type="button" className={`rounded-pill bg-ink px-4 py-1.5 font-semibold whitespace-nowrap text-paper hover:bg-accent-hover ${hitArea}`}>
                {t("header.signUp")}
              </button>
            </SignUpButton>
          </>
        ) : (
          <span className="h-9 w-32" aria-hidden />
        )}
      </nav>
    </Bar>
  );
}
