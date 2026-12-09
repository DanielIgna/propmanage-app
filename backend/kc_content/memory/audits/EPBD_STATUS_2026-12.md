# EPBD, CPE și ETS2 — stare la 2026-12-09

**Tip**: notă de referință (Knowledge Center)
**Verificat**: 2026-12-09, la sursele de la final (aceleași ca în ghidurile publice `/ghiduri/*` din lotul P3-4)
**Rol**: sursa internă de adevăr pentru afirmațiile despre EPBD, CPE și ETS2. Documentele mai vechi care spun altceva au în antet trimitere aici. Ele se marchează, nu se rescriu.

---

## 1. Ce e sigur

### CPE în România (Legea 372/2005 republicată, forma în vigoare din 25.07.2024)
- **Când e obligatoriu**: CPE se face pentru clădirile și unitățile de clădire (inclusiv apartamente) care se construiesc, se vând, se închiriază sau trec printr-o renovare majoră (art. 21).
- **Cine îl emite**: auditorul energetic pentru clădiri, la cererea proprietarului (art. 21 alin. 2).
- **Cât e valabil**: 10 ani de la eliberare. Excepție: o renovare majoră care schimbă consumurile (art. 21 alin. 2).
  - În aplicație valabilitatea se calculează pe server, în fișa CPE a proprietății (`backend/energy_certificate.py`, lotul L2).
- **Codul unic**: fiecare CPE primește un cod unic de înregistrare de la minister. Un certificat fără cod e nul de drept (art. 21 alin. 8).
- **Ce conține**: printre altele, energia primară, clasa energetică, indicele și clasa de emisii CO2 (art. 6), plus recomandări de reducere a consumului (art. 21 alin. 6).
- **La vânzare sau închiriere** (art. 22):
  - înainte de contract, cumpărătorul sau chiriașul primește o copie;
  - la vânzare, originalul se predă noului proprietar;
  - la înregistrarea contractului, se depune o copie la organul fiscal.
- **Sancțiunea civilă**: vânzarea fără copia CPE pusă la dispoziția cumpărătorului atrage nulitatea relativă a contractului (art. 22 alin. 4).
- **Anunțuri**:
  - anunțurile de vânzare sau închiriere trebuie să precizeze indicatorii din CPE (art. 24); obligația îi privește și pe agenți;
  - lipsa lor e contravenție, cu amendă de 5.000–7.500 lei (art. 36 alin. 1 lit. m, alin. 3 lit. a);
  - controlul îl face ISC (art. 37).

### EPBD reformată (Directiva (UE) 2024/1275)
- A intrat în vigoare pe **28.05.2024**. Termenul general de transpunere a fost **29.05.2026**.
- **Ce prevede pentru locuințe**, după rezumatul Comisiei:
  - CPE pe un model comun, cu criterii comune pentru clase și în format digital;
  - pentru clădirile rezidențiale, reducerea consumului mediu de energie primară cu 16% până în 2030 și cu 20–22% până în 2035;
  - cel puțin 55% din această reducere trebuie să vină din renovarea clădirilor cu cea mai slabă performanță.
- Din **01.01.2025** nu se mai acordă stimulente financiare pentru centralele de sine stătătoare pe combustibili fosili.
- **Nu există o interdicție individuală**: directiva nu interzice proprietarului să vândă sau să închirieze o locuință din clasa G. Obiectivele sunt la nivelul fondului de clădiri.
- **Pașaportul de renovare** (art. 12) **nu e obligatoriu pentru proprietari în România** la data verificării.

### ETS2 (Directiva (UE) 2023/959)
- Comisia Europeană (pagină actualizată pe 02.09.2026) spune că ETS2 devine **complet operațional în 2028**.
  - Monitorizarea și raportarea au început în 2025.
  - Furnizorii predau certificatele pentru emisiile unui an până la 31 mai a anului următor.
- **Fondul Social pentru Climă**: e finanțat din veniturile ETS2. Comisia estimează cel puțin 86,7 mld. € la nivelul UE în 2026–2032. Măsurile pentru România se stabilesc la nivel național.
- **Prețul certificatelor ETS2**: nu există încă un preț. Orice cifră din aplicație e un scenariu, nu o prognoză.

## 2. Ce NU e sigur (nu se afirmă ca fapt)

| Afirmație | Stare |
|---|---|
| Legea românească de transpunere a EPBD 2024 | Neidentificată la 2026-12-09. Până atunci se aplică Legea 372/2005 și metodologia Mc 001 în vigoare. |
| Noua scară A–G armonizată („A = emisii zero, G = cele mai slabe ~15% din fondul național”) | Așa prevede directiva, dar **nu e aplicată în RO** până la transpunere. Nu se prezintă ca regulă în vigoare. |
| Calendarul românesc de renovare minimă (pe clase sau pe ani) | Neidentificat. Nu se promite. |
| CPE digital și registru național consultabil public | Cerut de EPBD, dar stadiul în RO e neverificat. Afirmația „CPE format hârtie predominant” e neverificată. |
| Prețul ETS2 și efectul lui în factură | Necunoscut. Se folosesc doar scenarii etichetate. |

## 3. Reguli pentru produs
- **Clasa oficială** (A+…G) vine doar din fișa CPE a proprietății: documentul încărcat sau datele declarate.
- **Calculatorul de clasă** e o estimare: etichetat „estimare, nu clasa oficială”, cu `noindex` până la validarea configurației de către auditor.
- **Literele A–G ale hărții casei** sunt capitole de dosar, nu clase energetice (`AXIS_NOT_ENERGY_CLASS` în `houseHealthAxis.js`).
- **Orice text public** despre lege are data verificării și sursa.

## 4. Documente vechi marcate
Fiecare are în antet trimitere la această notă, iar rândurile depășite sunt marcate cu _[învechit — vezi EPBD_STATUS_2026-12]_:

| Document | Ce e depășit |
|---|---|
| `memory/audits/ROMANIA_PROPERTY_TRANSACTION_REGULATORY_AUDIT_v1.0.md` | l. 107: „RO va aplica cerințe mai stricte 2027–2030 (previzibil)”; l. 178: „CPE format hârtie predominant” (neverificat). |
| `memory/PRD.md` | l. 1010: „NU se implementează notă generală A-G” → acum: clasa A+…G doar pentru estimarea energetică (cu disclaimer) și pentru clasa oficială din fișa CPE. |
| `docs/p3-epbd-co2-calculator.md` | l. 12: scara A–G armonizată (neaplicată în RO); l. 17: „ETS2 amânat spre 2028 (de confirmat)” → confirmat de Comisie. |

**Altă problemă deschisă, fără legătură cu EPBD**: numărul de clădiri din clusterul C1 diferă între documente.
- `memory/PRD.md` dă 1120, iar `memory/audits/HARTABLOCURI_INTEGRATION.md` dă ≈785.
- Cifra corectă se ia din baza de date locală, nu din documente.

## 5. Surse
- Directiva (UE) 2024/1275 (EPBD reformată) — eur-lex.europa.eu/eli/dir/2024/1275
- Comisia Europeană, pagina despre EPBD — energy.ec.europa.eu
- Legea nr. 372/2005 privind performanța energetică a clădirilor, republicată (art. 6, 21, 22, 24, 36, 37) — legislatie.just.ro
- Comisia Europeană, „ETS2: buildings, road transport and additional sectors” — climate.ec.europa.eu
- Directiva (UE) 2023/959 (modificarea EU ETS) — eur-lex.europa.eu

**Următoarea verificare**: la publicarea legii de transpunere sau cel târziu la 2027-03-01.
