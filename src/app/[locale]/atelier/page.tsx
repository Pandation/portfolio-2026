import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";
import { Atelier } from "@/components/web-slinger/atelier";

// Page de travail pour régler le héros : absente du site en production.
export default async function AtelierPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  if (process.env.NODE_ENV === "production") notFound();
  return <Atelier />;
}
