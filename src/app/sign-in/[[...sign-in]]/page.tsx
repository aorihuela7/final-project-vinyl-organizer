import { Suspense } from "react";
import type { Metadata } from "next";
import { SignIn } from "@clerk/nextjs";
import { getTranslator } from "@/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getTranslator();
  return { title: t("header.signIn") };
}

export default function SignInPage() {
  return (
    <main className="flex flex-1 items-start justify-center px-4 py-10">
      <Suspense fallback={<p className="text-muted" role="status">…</p>}>
        <SignIn fallbackRedirectUrl="/app" signUpUrl="/sign-up" />
      </Suspense>
    </main>
  );
}
