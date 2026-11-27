/**
 * Clerk's sign-up, sign-in, and account menu in the visitor's language, built
 * from our own dictionaries (a partial Clerk localization, no extra package).
 * English keeps Clerk's own words except the sign-up subtitle, which says why
 * to sign up; the other English strings under "clerk" are the source the
 * translations follow. Anything not listed here stays in Clerk's English.
 */
import type { ClerkProvider } from "@clerk/nextjs";
import { LOCALE_TAGS, translator, type Locale } from "./core";

export type ClerkLocalization = NonNullable<Parameters<typeof ClerkProvider>[0]["localization"]>;

/** Clerk fills these in itself; the dictionaries use {app} and {provider} like every other string. */
const CLERK_APP_NAME = "{{applicationName}}";
const CLERK_PROVIDER = "{{provider|titleize}}";

export function clerkLocalization(locale: Locale): ClerkLocalization {
  const { t } = translator(locale);
  const signUpSubtitle = t("clerk.signUpSubtitle");
  if (locale === "en") return { signUp: { start: { subtitle: signUpSubtitle } } };
  return {
    locale: LOCALE_TAGS[locale],
    dividerText: t("clerk.or"),
    socialButtonsBlockButton: t("clerk.continueWith", { provider: CLERK_PROVIDER }),
    formFieldLabel__emailAddress: t("clerk.emailLabel"),
    formFieldLabel__password: t("clerk.passwordLabel"),
    formFieldInputPlaceholder__emailAddress: t("clerk.emailPlaceholder"),
    formFieldInputPlaceholder__password: t("clerk.passwordPlaceholder"),
    formFieldInputPlaceholder__signUpPassword: t("clerk.newPasswordPlaceholder"),
    formFieldAction__forgotPassword: t("clerk.forgotPassword"),
    formFieldAction__showPassword: t("clerk.showPassword"),
    formFieldAction__hidePassword: t("clerk.hidePassword"),
    formButtonPrimary: t("clerk.continue"),
    signUp: {
      start: { title: t("clerk.signUpTitle"), subtitle: signUpSubtitle, actionText: t("clerk.haveAccount"), actionLink: t("clerk.signInLink") },
    },
    signIn: {
      start: {
        title: t("clerk.signInTitle", { app: CLERK_APP_NAME }),
        subtitle: t("clerk.signInSubtitle"),
        actionText: t("clerk.noAccount"),
        actionLink: t("clerk.signUpLink"),
      },
      password: { title: t("clerk.passwordTitle"), subtitle: t("clerk.passwordSubtitle"), actionLink: t("clerk.otherMethod") },
    },
    userButton: {
      action__manageAccount: t("clerk.manageAccount"),
      action__signOut: t("clerk.signOut"),
      action__openUserMenu: t("clerk.openMenu"),
      action__closeUserMenu: t("clerk.closeMenu"),
    },
    unstable__errors: {
      form_identifier_not_found: t("clerk.errors.notFound"),
      form_password_incorrect: t("clerk.errors.wrongPassword"),
      form_identifier_exists__email_address: t("clerk.errors.emailTaken"),
      form_param_format_invalid__email_address: t("clerk.errors.emailInvalid"),
      form_password_pwned: t("clerk.errors.breachedPassword"),
    },
  };
}
