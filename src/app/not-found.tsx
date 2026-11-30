import Link from "next/link";
import type { Metadata } from "next";
import { getTranslator } from "@/i18n/server";
import { btnPrimary } from "@/components/ui";

/** The tab says what the page says, in the visitor's language, like every other page. */
export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getTranslator();
  return { title: t("notFound.title") };
}

export default async function NotFound() {
  const { t } = await getTranslator();
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-3 px-4 py-16">
      <h1 className="font-display text-brand text-ink">{t("notFound.title")}</h1>
      <p className="text-muted">{t("notFound.text")}</p>
      <Link href="/" className={`${btnPrimary} self-start`}>
        {t("notFound.home")}
      </Link>
    </main>
  );
}
