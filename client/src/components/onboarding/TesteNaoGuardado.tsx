import { useTranslation } from 'react-i18next';

const COPY = {
  pt: {
    title: 'Você já tem um restaurante nesta conta',
    body: (name: string) => `O teste ${name ? `de ${name} ` : ''}não foi guardado, porque cada conta tem um restaurante só. O seu continua como estava.`,
    other: 'Para ficar com o teste, abra a página dele e entre com outra conta.',
    panel: 'Ir para o meu painel', test: 'Ver o teste',
  },
  en: {
    title: 'This account already has a restaurant',
    body: (name: string) => `The test ${name ? `of ${name} ` : ''}was not kept, because each account has one restaurant. Yours is as it was.`,
    other: 'To keep the test, open its page and sign in with another account.',
    panel: 'Go to my panel', test: 'See the test',
  },
  es: {
    title: 'Esta cuenta ya tiene un restaurante',
    body: (name: string) => `La prueba ${name ? `de ${name} ` : ''}no se guardó, porque cada cuenta tiene un solo restaurante. El tuyo sigue como estaba.`,
    other: 'Para quedarte con la prueba, abre su página y entra con otra cuenta.',
    panel: 'Ir a mi panel', test: 'Ver la prueba',
  },
} as const;

/** An owner with a restaurant tried to keep a test: what happened, and both ways on. */
export default function TesteNaoGuardado({ name, token, panelHref }: { name: string; token: string; panelHref: string }) {
  const { i18n } = useTranslation();
  const lang = i18n?.language || 'pt';
  const copy = COPY[lang.startsWith('es') ? 'es' : lang.startsWith('en') ? 'en' : 'pt'];
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col items-center justify-center gap-4 px-6 text-center">
      <h1 className="font-serif text-3xl text-deep-charcoal text-balance">{copy.title}</h1>
      <p className="text-[15px] text-amber-800">{copy.body(name)}</p>
      <p className="text-[15px] text-warm-stone">{copy.other}</p>
      <a href={panelHref} className="inline-flex min-h-11 items-center rounded-full bg-burgundy px-6 text-sm font-medium text-white hover:bg-burgundy-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-deep-charcoal/50">
        {copy.panel}
      </a>
      <a href={`/demo/${encodeURIComponent(token)}`} className="inline-flex min-h-11 items-center text-sm text-stone-gray underline underline-offset-2 hover:text-deep-charcoal">
        {copy.test}
      </a>
    </main>
  );
}
