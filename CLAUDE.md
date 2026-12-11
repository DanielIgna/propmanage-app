# PropManage — reguli critice (se încarcă la fiecare sesiune; ține-l scurt)

- Răspunde în **română, scurt, la subiect**: ce s-a schimbat, ce s-a testat, ce rămâne.
- Commit-uri locale: oricâte. **Push / deploy doar după regulile de mai jos.**
- Nu pomeni site-ul live (propmanage.ro / Emergent) decât dacă ești întrebat.
- Pentru orice task pe cod: încarcă skill-ul `propmanage` (reguli, hartă, ID-uri, economie de tokeni); doar la nevoie `propmanage-ssr`, `propmanage-db`, `propmanage-deploy`. Nu re-explora ce e descris acolo.

## Push-uri și costuri Vercel
- Fiecare push pe GitHub pornește un build pe Vercel, care costă bani. Țintă: max. 20 $/lună.
- Push doar pe ramura `migrare-vercel` (merge direct live pe propmanage.ro), niciodată pe `main`, fără force push.
- Nu face push după fiecare commit. Lucrează local, commit-uri cât vrei, dar push doar când o bucată de lucru e terminată și testată, ideal o dată pe zi sau mai rar.
- Înainte de push rulează testele; dacă pică, nu face push.
- Nu crea ramuri noi pe GitHub și nu deschide PR-uri fără să întrebi (fiecare face build de test).
- Înainte de push spune ce urmează să publici și așteaptă OK-ul. După push, dă SHA-ul.
- Nu modifica setări pe Vercel sau Supabase.
