# Upozornění, podmínky a ochrana osobních údajů

Platí od 29. 11. 2026. Používáním softwaru z tohoto repozitáře s nimi souhlasíš.

## Používáš na vlastní nebezpečí

Classmate je zdarma a je to open source software pod licencí [MIT](LICENSE). Poskytuje se **„tak, jak je“, bez jakýchkoli záruk**,
výslovných i předpokládaných. Instaluješ, provozuješ a používáš ho **na vlastní nebezpečí**. Autoři a přispěvatelé neodpovídají
za žádnou škodu, která vznikne jeho používáním nebo nemožností ho používat, například za ztrátu dat, zmeškanou hodinu, test či úkol,
chybně zobrazenou známku nebo rozvrh, ani za škodu na zařízení nebo serveru.

## Neoficiální projekt

Classmate není oficiální aplikací žádné školy, společnosti BAKALÁŘI software s.r.o., Strava.cz ani jiné firmy a nikdo z nich ho nepodporuje.
Názvy Bakaláři a Strava.cz patří jejich vlastníkům. Napojení na tyto služby používá neoficiální rozhraní jejich mobilních aplikací
a přihlašuje se vlastním účtem uživatele. Každý sám odpovídá za dodržení podmínek těchto služeb a pravidel své školy.
Služby mohou rozhraní kdykoli změnit nebo omezit.

**Údaje nemusí být přesné.** Rozvrh, suplování, známky, absence, zprávy i obědy se přebírají z jiných služeb. Rozhodující jsou vždy
údaje v oficiálních systémech školy a informace od vyučujících.

## Provozovatel odpovídá za svůj server

Kdo Classmate spustí pro třídu nebo pro sebe, stává se **provozovatelem** a **správcem osobních údajů** uživatelů na svém serveru
(podle GDPR). Je na něm:

- mít a zveřejnit vlastní **pravidla používání** a **zásady ochrany osobních údajů**. Aplikace je obsahuje jako šablonu
  (stránky `/pravidla-pouzivani` a `/zasady-ochrany-osobnich-udaju`, údaje doplní z `.env`: `OPERATOR_NAME`, `CONTACT_EMAIL`,
  `SMTP_PROVIDER_NAME`); zkontroluj je a uprav podle skutečnosti,
- zabezpečit server, zálohovat data a uchovat tajný klíč `APP_SECRET`,
- vyřizovat žádosti uživatelů (přístup, oprava, výmaz dat) a nahlásit případný únik dat,
- dodržovat podmínky služeb, na které Classmate napojí (Bakaláři, Strava.cz, Google Gemini, Stripe, Todoist a další).

Autoři Classmate žádný server za provozovatele neprovozují a k datům na něm nemají přístup.

## Kontakt

[info@classmate.cz](mailto:info@classmate.cz) · chyby a dotazy přes Issues v repozitáři.
