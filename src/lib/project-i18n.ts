import { createTranslator } from './i18n.ts'

export const projectT = createTranslator({
  pl: {
    'The project setup is invalid.': 'Konfiguracja projektu jest niepoprawna.',
    'The generated project is incomplete.': 'Generator zwrócił niekompletny projekt.',
    'The generated lesson is missing a project exercise.': 'W wygenerowanej lekcji brakuje zadania z projektem.',
    'The generated Vue project is incomplete.': 'Generator zwrócił niekompletny projekt Vue.',
    'The generated Vue lesson is missing a project exercise.': 'W wygenerowanej lekcji brakuje zadania z projektem Vue.',
    'Open the desktop app to preview the project and run browser checks.': 'Otwórz aplikację desktopową, żeby uruchomić podgląd projektu i testy w przeglądarce.',
    'Build preview': 'Zbuduj podgląd',
    'Building the project…': 'Kompilowanie projektu…',
    'Open Chromium DevTools': 'Otwórz DevTools Chromium',
    'The preview shows the last successful build.': 'Podgląd pokazuje ostatnią udaną kompilację.',
    'Project checks are unavailable.': 'Testy projektu są niedostępne.',
    'Run browser checks': 'Uruchom testy w Chromium',
    'Check in Chromium': 'Sprawdź w Chromium',
  },
})
