import { Suspense, type ComponentProps, type ReactNode } from "react";
import type { Metadata, Viewport } from "next";
import { Belleza, Nunito_Sans } from "next/font/google";
import { ClerkProvider } from "@clerk/nextjs";
import { SiteHeader, SiteHeaderFallback } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";
import { InlineScript } from "@/components/inline-script";
import { I18nProvider } from "@/i18n/client";
import { clerkLocalization } from "@/i18n/clerk";
import { getLocale, getTranslator } from "@/i18n/server";
import { LOCALE_COOKIE } from "@/i18n/core";
import { APP_NAME } from "@/lib/config";
import "./globals.css";

const belleza = Belleza({ weight: "400", subsets: ["latin", "latin-ext"], variable: "--font-belleza", display: "swap" });
const nunito = Nunito_Sans({ subsets: ["latin", "latin-ext"], variable: "--font-nunito", display: "swap" });

/** The description in the visitor's language; each page's title is followed by the app's name. */
export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getTranslator();
  return { title: { default: APP_NAME, template: `%s – ${APP_NAME}` }, description: t("meta.pitch") };
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#d3dbcd",
};

/**
 * Clerk's sign-in, sign-up, and account screens in Nogal colors and type: paper
 * pill fields, an ink pill button, and the display face for titles, like the
 * app's own forms. Clerk works its shades out from the colors here, so they're
 * the tokens' values (tokens.css); the element styles use the tokens directly.
 */
const CLERK_APPEARANCE = {
  variables: {
    colorPrimary: "#22302a",
    colorBackground: "#fbfaf6",
    colorForeground: "#22302a",
    colorInput: "#fbfaf6",
    colorInputForeground: "#22302a",
    fontFamily: "var(--font-nunito), 'Avenir Next', system-ui, sans-serif",
    borderRadius: "4px",
  },
  elements: {
    headerTitle: { fontFamily: "var(--font-display)", fontWeight: 400, fontSize: "var(--text-2xl)", lineHeight: 1.15 },
    formFieldInput: { borderRadius: "var(--radius-pill)", backgroundColor: "var(--color-paper)" },
    formButtonPrimary: {
      borderRadius: "var(--radius-pill)",
      background: "var(--color-ink)",
      // As flat as the app's ink pills: no sheen, and no shadow (Clerk sets it on a more specific rule, hence the repeated class).
      "&::after": { display: "none" },
      "&&&": { boxShadow: "none" },
      "&:hover": { background: "var(--color-accent-hover)" },
    },
    socialButtonsBlockButton: { borderRadius: "var(--radius-pill)" },
  },
} satisfies ComponentProps<typeof ClerkProvider>["appearance"];

/** Sets <html lang> from the locale cookie before the first paint (the shell is prerendered in English). */
const LANG_SCRIPT = `try{var m=document.cookie.match(/(?:^|; )${LOCALE_COOKIE}=(en|es|pt)(?:;|$)/);if(m)document.documentElement.lang=m[1]==="pt"?"pt-BR":m[1]}catch(e){}`;

/**
 * Reads the language inside the Suspense boundary, so the rest of each route
 * can still be prerendered. Clerk sits in here too, so its sign-up, sign-in,
 * and account menu speak the same language (a language change refreshes this).
 */
async function LocaleRoot({ children }: { children: ReactNode }) {
  const locale = await getLocale();
  return (
    <ClerkProvider appearance={CLERK_APPEARANCE} localization={clerkLocalization(locale)}>
      <I18nProvider locale={locale}>{children}</I18nProvider>
    </ClerkProvider>
  );
}

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${belleza.variable} ${nunito.variable} h-full antialiased`} suppressHydrationWarning>
      <head>
        <InlineScript html={LANG_SCRIPT} />
      </head>
      <body className="flex min-h-full flex-col">
        <Suspense fallback={<SiteHeaderFallback />}>
          <LocaleRoot>
            <SiteHeader />
            <div className="flex flex-1 flex-col">{children}</div>
          </LocaleRoot>
        </Suspense>
        <SiteFooter />
      </body>
    </html>
  );
}
