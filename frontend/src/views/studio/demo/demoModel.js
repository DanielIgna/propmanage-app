/**
 * Apartamentul demo pentru prezentarea publică (marketing): 2 camere, ~52 m², cu instalații,
 * fișe de întreținere, un marcaj și două evaluări House Health. Datele sunt relative la `today`,
 * ca prezentarea să arate la fel oricând (o revizie întârziată, o garanție care expiră etc.).
 */
import { migrateModel, makeFixture, makeRun } from "../model/schema";
import { autoMep } from "../model/autoMep";

const day = (today, months, days = 0) => {
  const d = new Date(`${today}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + months);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

const W = (id, x1, y1, x2, y2, t = 25) => ({ id, x1, y1, x2, y2, thickness: t, height: 260 });
const O = (id, wall, kind, offset, width) => ({ id, wall, kind, offset, width, height: kind === "window" ? 140 : 210, sill: kind === "window" ? 90 : 0 });
const R = (id, name, type, points, floor) => ({ id, name, type, points, floor });
const I = (id, kind, x, y, w, d, h, rot = 0, color = null) => ({ id, kind, x, y, rot, w, d, h, color });
const F = (id, type, x, y, extra = {}) => makeFixture(type, x, y, { id, ...extra });
const Run = (id, type, points, extra = {}) => makeRun(type, points, { id, ...extra });

export const DEMO_ROOMS = { living: "r_living", dormitor: "r_dorm", baie: "r_baie", hol: "r_hol", bucatarie: "r_buc" };

export function demoModel(today = new Date().toISOString().slice(0, 10)) {
  const walls = [
    W("w_n", 0, 0, 900, 0), W("w_e", 900, 0, 900, 620), W("w_s", 900, 620, 0, 620), W("w_w", 0, 620, 0, 0),
    W("w_i1", 500, 0, 500, 620, 12), W("w_i2", 0, 380, 500, 380, 12), W("w_i3", 250, 380, 250, 620, 12), W("w_i4", 500, 300, 900, 300, 12),
  ];
  const openings = [
    O("o1", "w_n", "window", 250, 180), O("o2", "w_n", "window", 700, 150), O("o3", "w_e", "window", 460, 120),
    O("o4", "w_s", "door", 520, 95), O("o5", "w_i1", "door", 200, 90), O("o6", "w_i2", "door", 380, 80),
    O("o7", "w_i3", "door", 120, 80), O("o8", "w_i4", "door", 80, 90), O("o9", "w_i1", "opening", 520, 90),
  ];
  const rooms = [
    R(DEMO_ROOMS.living, "Living", "living", [[0, 0], [500, 0], [500, 380], [0, 380]], "parchet_stejar"),
    R(DEMO_ROOMS.dormitor, "Dormitor", "dormitor", [[500, 0], [900, 0], [900, 300], [500, 300]], "parchet_stejar"),
    R(DEMO_ROOMS.baie, "Baie", "baie", [[0, 380], [250, 380], [250, 620], [0, 620]], "gresie_alba"),
    R(DEMO_ROOMS.hol, "Hol", "hol", [[250, 380], [500, 380], [500, 620], [250, 620]], "gresie_gri"),
    R(DEMO_ROOMS.bucatarie, "Bucătărie", "bucatarie", [[500, 300], [900, 300], [900, 620], [500, 620]], "gresie_gri"),
  ];
  const items = [
    I("i1", "sofa", 200, 300, 220, 95, 85, 180, "#6b7280"), I("i2", "table", 200, 190, 110, 60, 45),
    I("i3", "tv", 200, 30, 180, 45, 55), I("i4", "rug", 200, 220, 240, 170, 1, 0, "#d6c7b0"),
    I("i5", "plant", 450, 50, 45, 45, 120), I("i6", "bed", 700, 140, 160, 205, 50, 0, "#e5e7eb"),
    I("i7", "wardrobe", 620, 270, 200, 60, 230, 180), I("i8", "kitchen", 720, 590, 300, 60, 90, 180),
    I("i9", "fridge", 875, 400, 60, 65, 200, 270), I("i10", "table", 650, 430, 120, 80, 75), I("i11", "toilet", 40, 580, 40, 65, 40, 0),
    I("i12", "sink", 130, 600, 60, 45, 85, 180), I("i13", "bathtub", 40, 450, 75, 170, 58, 90),
  ];

  const fixtures = [
    // electric
    F("f_tablou", "tablou", 480, 606),
    F("f_l_liv", "lampa", 250, 190), F("f_l_dorm", "lampa", 700, 150), F("f_l_baie", "lampa", 125, 500),
    F("f_l_hol", "lampa", 375, 500), F("f_l_buc", "lampa", 700, 460),
    F("f_p_liv1", "priza_dubla", 200, 14), F("f_p_liv2", "priza", 14, 250), F("f_p_dorm", "priza_dubla", 600, 14),
    F("f_p_buc", "priza_dubla", 620, 606), F("f_p_baie", "priza", 236, 420, { z: 110 }),
    F("f_i_liv", "intrerupator", 494, 300), F("f_i_dorm", "intrerupator", 520, 294),
    F("f_p_liv3", "priza_dubla", 486, 120), F("f_p_liv4", "priza", 14, 80), F("f_p_dorm2", "priza", 520, 120),
    F("f_p_dorm3", "priza", 886, 120), F("f_p_buc2", "priza_dubla", 800, 606, { z: 110 }), F("f_p_buc3", "priza", 886, 400),
    F("f_p_hol", "priza", 264, 560), F("f_i_baie", "intrerupator", 264, 420), F("f_i_hol", "intrerupator", 400, 606),
    F("f_i_buc", "intrerupator", 514, 340), F("f_l_buc2", "lampa", 650, 430), F("f_l_liv2", "lampa", 200, 80),
    // apă, încălzire, gaz
    F("f_contor_apa", "contor_apa", 14, 400), F("f_ar_baie", "apa_rece", 130, 612), F("f_ac_baie", "apa_calda", 150, 612),
    F("f_ar_buc", "apa_rece", 680, 612), F("f_ac_buc", "apa_calda", 700, 612),
    F("f_centrala", "centrala", 886, 340), F("f_cal_baie", "calorifer", 14, 500, { label: "Port-prosop" }),
    F("f_distrib", "distribuitor", 488, 450, { rot: 90 }), F("f_termostat", "termostat", 14, 300),
    // ventilație cu recuperare de căldură, în tavanul fals din hol
    F("f_recuperator", "recuperator", 340, 450), F("f_contor_gaz", "contor_gaz", 886, 600), F("f_racord_aragaz", "racord_aragaz", 800, 612),
    F("f_vent_baie", "ventilator", 14, 600), F("f_hota", "hota", 760, 600),
  ];
  const runs = [
    Run("r_a1", "teava_rece", [[14, 400, 30], [130, 612, 30]]),
    Run("r_a2", "teava_rece", [[14, 400, 20], [14, 330, 20], [600, 330, 20], [680, 612, 20]]),
    Run("r_a3", "teava_calda", [[862, 330, 120], [850, 325, 45], [700, 612, 45]]),
    Run("r_a4", "teava_calda", [[700, 612, 45], [600, 355, 45], [150, 355, 45], [150, 612, 45]]),
    // centrală → distribuitor (tur/retur), apoi serpentinele generate; port-prosopul din baie separat
    Run("r_t1", "teava_tur", [[880, 340, 15], [520, 340, 15], [520, 440, 15], [494, 440, 15]]),
    Run("r_t2", "teava_retur", [[880, 348, 22], [528, 348, 22], [528, 460, 22], [494, 460, 22]]),
    Run("r_t3", "teava_tur", [[488, 470, 12], [300, 470, 12], [300, 500, 12], [14, 500, 12]]),
    Run("r_g1", "teava_gaz", [[886, 600, 60], [886, 345, 60], [886, 340, 150]]),
    Run("r_g2", "teava_gaz", [[886, 600, 60], [800, 612, 60]]),
  ];

  const ref = (id) => `fixture:${id}`;
  const hist = (at, text) => [{ at: `${at}T09:00:00.000Z`, by: "Echipa PropManage", text }];
  const care = {
    [ref("f_centrala")]: {
      installed: day(today, -62), installer: "Termo Confort SRL (verificat)", warranty_until: day(today, -38),
      service_months: 12, last_service: day(today, -14), replace_by: day(today, 58),
      notes: "Centrală în condensare 24 kW. Revizia anuală e obligatorie pentru siguranța instalației de gaz.",
      docs: [{ name: "Certificat de garanție.pdf" }, { name: "Proces-verbal revizie.pdf" }],
      history: hist(day(today, -14), "Revizie anuală: curățat schimbătorul, verificat arzătorul"),
    },
    [ref("f_tablou")]: {
      installed: day(today, -30), installer: "Electro Expert SRL (verificat)", warranty_until: day(today, 0, 20),
      service_months: 24, last_service: day(today, -6), notes: "Diferențial 30 mA pe circuitele de baie și bucătărie.",
      history: hist(day(today, -6), "Verificare PRAM și strângere conexiuni"),
    },
    [ref("f_contor_gaz")]: {
      installed: day(today, -90), service_months: 24, last_service: day(today, -10), replace_by: day(today, 30),
      history: hist(day(today, -10), "Verificare tehnică periodică"),
    },
    [ref("f_vent_baie")]: {
      installed: day(today, -20), installer: "Montaj propriu", service_months: 6, last_service: day(today, -2),
      notes: "Curățare filtru la 6 luni.", history: hist(day(today, -2), "Filtru curățat"),
    },
  };

  const flags = [
    { id: "fl_demo1", kind: "limit", text: "Fisură fină la colțul ferestrei — de urmărit la următoarea evaluare", at: [330, 14, 235], ref: null, lvl: "L0", by: "Echipa PropManage", created: `${day(today, -1)}T10:00:00.000Z` },
  ];

  const evPrev = { id: "ev_vara", date: day(today, -6), title: "Vară", by: "Echipa PropManage", created: `${day(today, -6)}T10:00:00.000Z` };
  const evNow = { id: "ev_iarna", date: day(today, 0, -10), title: "Iarnă", by: "Echipa PropManage", created: `${day(today, 0, -10)}T10:00:00.000Z` };
  const rd = (id, ev, kind, value, at, note = "") => ({ id, eval: ev.id, kind, value, at, lvl: "L0", note, by: "Echipa PropManage", created: ev.created });
  const readings = [
    rd("rd1", evPrev, "rh", 55, [250, 190, 120]), rd("rd2", evPrev, "rh", 50, [700, 150, 120]), rd("rd3", evPrev, "rh", 63, [125, 500, 120]),
    rd("rd4", evPrev, "co2", 820, [700, 460, 120]), rd("rd5", evPrev, "rh", 48, [375, 500, 120]),
    rd("rd6", evNow, "rh", 46, [250, 190, 120]), rd("rd7", evNow, "co2", 780, [250, 230, 120]),
    rd("rd8", evNow, "surface", 13.8, [890, 20, 200], "Colț exterior, sub fereastră"), rd("rd9", evNow, "rh", 52, [700, 150, 120]),
    rd("rd10", evNow, "rh", 72, [125, 500, 120], "Condens pe oglindă și tavan"), rd("rd11", evNow, "wall", 6.2, [14, 450, 40], "Zona căzii"),
    rd("rd12", evNow, "socket", "no_earth", [236, 420, 110]), rd("rd13", evNow, "co2", 1120, [700, 460, 120]),
    rd("rd14", evNow, "rh", 47, [375, 500, 120]), rd("rd15", evNow, "radon", 70, [375, 520, 40]),
  ];

  // instalațiile complete (electric prin tavan, pardoseală la 15 cm, ventilație) le face generatorul
  const base = { walls, openings, rooms, items, fixtures, runs, settings: { wall_height: 260 } };
  const full = autoMep(base).model;
  return migrateModel({
    version: 2, ...full, views: [],
    level: { id: "L0", name: "Parter", elev: 0 }, levels: [], care, flags, evals: [evPrev, evNow], readings,
  });
}
