export type SupportedLocale = 'en';

const dictionaries = {
  en: () => import('./locales/en').then((module) => module.en)
};

export async function getDictionary(locale: SupportedLocale = 'en') {
  return dictionaries[locale]();
}
