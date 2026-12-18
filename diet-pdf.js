/* Diet plan PDF — Achraf Ahmadi Coaching
 * Builds the two-page nutrition plan (training day + rest day) from a client's
 * profile, in the same layout as the hand-made plans, and opens the print dialog
 * ("Save as PDF"). Used by diet-admin.html.
 *
 * Meals, foods and the macro formula are copied from diet.html — keep them in sync.
 */
(function () {
  const SET = {pro:2.2, fat:0.7, bulkCarbs:{Low:500,Moderate:450,High:400}, cutDef:500, restCarb:.15, hiCarb:.30, hiFat:.30};
  const ACT = {Sedentary:1.2, Light:1.375, Moderate:1.55, 'Very active':1.725, Athlete:1.9};

  // v = grams of the food's main macro per 100 g (what diet.html uses to size portions).
  // k/p/c/f = full values per 100 g (per 100 ml for juice), raw/dry as the app says.
  const FOODS = {
    P: [
      {n:'Chicken breast',a:'صدر الدجاج',v:22.5,k:110,p:22.5,c:0,f:1.2,how:'RAW WEIGHT'},
      {n:'Turkey breast',a:'صدر الدندون',v:23.7,k:114,p:23.7,c:0,f:1.5,how:'RAW WEIGHT'},
      {n:'Lean beef (5%)',a:'لحم البگري هبرة (5%)',v:21.4,k:137,p:21.4,c:0,f:5,how:'RAW WEIGHT'},
      {n:'Chicken liver',a:'كبدة الدجاج',v:16.9,k:119,p:16.9,c:0.7,f:4.8,how:'RAW WEIGHT'},
      {n:'Tuna in water',a:'طون فالما',v:25.5,k:116,p:25.5,c:0,f:0.8,how:'DRAINED'},
      {n:'Sardines',a:'سردين',v:24.6,k:208,p:24.6,c:0,f:11.5,how:'DRAINED'},
      {n:'White fish (merlan, cod)',a:'حوت بيض (ميرلان)',v:18,k:82,p:18,c:0,f:0.7,how:'RAW WEIGHT'},
      {n:'Shrimp',a:'كروفيت',v:20.1,k:85,p:20.1,c:0,f:0.5,how:'RAW WEIGHT'},
      {n:'Egg whites',a:'بياض البيض',v:10.9,k:52,p:10.9,c:0.7,f:0.2,how:''},
      {n:'Whole eggs',a:'بيض كامل',v:12.6,k:143,p:12.6,c:0.7,f:9.5,how:'1 EGG ≈ 50 G'},
      {n:'Greek yogurt 0%',a:'ياغورت يوناني 0%',v:10.2,k:59,p:10.2,c:3.6,f:0.4,how:''},
      {n:'Whey protein',a:'واي بروتين',v:78,k:380,p:78,c:6,f:5,how:'POWDER'}],
    C: [
      {n:'Basmati rice',a:'روز بسمتي',v:78,k:354,p:7.3,c:78,f:0.9,how:'DRY WEIGHT'},
      {n:'Oats',a:'الشوفان',v:66.3,k:389,p:16.9,c:66.3,f:6.9,how:'DRY WEIGHT'},
      {n:'Cream of rice',a:'كريم دو ريز',v:80,k:370,p:6.5,c:80,f:0.5,how:'DRY WEIGHT'},
      {n:'Potatoes',a:'البطاطا',v:17.5,k:77,p:2,c:17.5,f:0.1,how:'RAW WEIGHT'},
      {n:'Sweet potatoes',a:'البطاطا الحلوة',v:20.1,k:86,p:1.6,c:20.1,f:0.1,how:'RAW WEIGHT'},
      {n:'Pasta',a:'المقرونية',v:75,k:371,p:13,c:75,f:1.5,how:'DRY WEIGHT'},
      {n:'Khobz / bread',a:'الخبز',v:49,k:265,p:9,c:49,f:3.2,how:''},
      {n:'Dates',a:'التمر',v:75,k:282,p:2.5,c:75,f:0.4,how:'PITTED'},
      {n:'Banana',a:'البنان',v:22.8,k:89,p:1.1,c:22.8,f:0.3,how:'PEELED'},
      {n:'Apple',a:'التفاح',v:13.8,k:52,p:0.3,c:13.8,f:0.2,how:''},
      {n:'Orange juice',a:'عصير الليمون',v:10.4,k:45,p:0.7,c:10.4,f:0.2,how:'',unit:'ML'},
      {n:'Honey',a:'العسل',v:82.4,k:304,p:0.3,c:82.4,f:0,how:''},
      {n:'Rice cakes',a:'گاليت دو ريز',v:81,k:387,p:8,c:81,f:2.8,how:''},
      {n:'Carb powder',a:'كارب باودر',v:95,k:380,p:0,c:95,f:0,how:'CYCLIC DEXTRIN'}],
    F: [
      {n:'Olive oil',a:'زيت الزيتون',v:100,k:884,p:0,c:0,f:100,how:'1 TBSP ≈ 14 G'},
      {n:'Almonds',a:'اللوز',v:49.9,k:579,p:21.2,c:21.6,f:49.9,how:''},
      {n:'Walnuts',a:'الگرگاع',v:65.2,k:654,p:15.2,c:13.7,f:65.2,how:''},
      {n:'Cashews',a:'الكاجو',v:43.9,k:553,p:18.2,c:30.2,f:43.9,how:''},
      {n:'Peanut butter',a:'زبدة الكاوكاو',v:50,k:588,p:25,c:20,f:50,how:''},
      {n:'Avocado',a:'لافوكا',v:14.7,k:160,p:2,c:8.5,f:14.7,how:'FLESH ONLY'},
      {n:'Egg yolks',a:'صفار البيض',v:26.5,k:322,p:15.9,c:3.6,f:26.5,how:'1 YOLK ≈ 17 G'}]
  };
  // The swap shown as an "OR" row under each protein and carb.
  const ALT = {
    'Chicken breast':'Lean beef (5%)','Turkey breast':'Chicken breast','Lean beef (5%)':'Chicken breast',
    'Chicken liver':'Lean beef (5%)','Tuna in water':'Chicken breast','Sardines':'Tuna in water',
    'White fish (merlan, cod)':'Tuna in water','Shrimp':'White fish (merlan, cod)','Egg whites':'Greek yogurt 0%',
    'Whole eggs':'Egg whites','Greek yogurt 0%':'Egg whites','Whey protein':'Greek yogurt 0%',
    'Basmati rice':'Potatoes','Potatoes':'Sweet potatoes','Sweet potatoes':'Potatoes','Oats':'Cream of rice',
    'Cream of rice':'Oats','Pasta':'Basmati rice','Khobz / bread':'Oats','Dates':'Banana','Banana':'Dates',
    'Honey':'Dates','Rice cakes':'Khobz / bread','Apple':'Banana'
  };
  const TMEALS = [
    {n:['Meal 1','الوجبة 1'],s:[.17,.15,.25],d:['Egg whites','Oats','Almonds']},
    {n:['Meal 2','الوجبة 2'],s:[.17,.15,.25],d:['Chicken breast','Basmati rice','Olive oil']},
    {n:['Meal 3','الوجبة 3'],s:[.16,.15,.25],d:['Lean beef (5%)','Potatoes','Olive oil']},
    {n:['Meal 4','الوجبة 4'],s:[.16,.15,.25],d:['Tuna in water','Sweet potatoes','Avocado']},
    {n:['Pre-Workout','قبل التمرين'],s:[.17,.15,0],d:['Chicken breast','Basmati rice',null],tip:'1–1.5 H BEFORE TRAINING · LOW FAT'},
    {n:['Intra-Workout','وسط التمرين'],s:[0,.10,0],d:[null,'Carb powder',null],tip:'SIP DURING TRAINING + 10 G EAAS'},
    {n:['Post-Workout','بعد التمرين'],s:[.17,.15,0],d:['White fish (merlan, cod)','Basmati rice',null],tip:'WITHIN 1 H AFTER TRAINING · LOW FAT'}];
  const RMEALS = [
    {n:['Meal 1','الوجبة 1'],s:[.2,.2,.2],d:['Egg whites','Oats','Almonds']},
    {n:['Meal 2','الوجبة 2'],s:[.2,.2,.2],d:['Chicken breast','Basmati rice','Olive oil']},
    {n:['Meal 3','الوجبة 3'],s:[.2,.2,.2],d:['Lean beef (5%)','Potatoes','Olive oil']},
    {n:['Meal 4','الوجبة 4'],s:[.2,.2,.2],d:['Tuna in water','Sweet potatoes','Avocado']},
    {n:['Meal 5','الوجبة 5'],s:[.2,.2,.2],d:['Chicken breast','Basmati rice','Peanut butter']}];

  const r5 = x => Math.round(x / 5) * 5;
  // Pre/post-workout carb level, same as diet.html.
  const PERI = [{pp:.15,m:.15},{pp:.20,m:.125},{pp:.25,m:.10}];
  // Meals a day, set by the coach: profile.meals = 3, 4 or 5 (empty = standard: 5 on rest days,
  // 4 meals + pre + intra + post on training days). On training days pre- and post-workout count
  // as two of the meals. Each meal keeps its index (idx) so food choices and ticks stay with it:
  // regular meals are 0..R-1, pre 4, intra 5, post 6.
  function mealsFor(key, n) {
    n = +n || 0;
    if (key === 'R') {
      if (!n) return RMEALS.map((m, i) => ({...m, idx: i}));
      return RMEALS.slice(0, n).map((m, i) => ({...m, idx: i, s: [1/n, 1/n, 1/n]}));
    }
    if (!n) return TMEALS.map((m, i) => ({...m, idx: i}));
    const r = n - 2;
    // protein split evenly over the n meals (none in the intra shake); fat only in regular meals
    return TMEALS.slice(0, r).map((m, i) => ({...m, idx: i, s: [1/n, .6/r, 1/r]}))
      .concat(TMEALS.slice(4).map((m, j) => ({...m, idx: 4 + j, s: [j === 1 ? 0 : 1/n, m.s[1], 0]})));
  }
  const mealCount = (key, n) => mealsFor(key === 'R' ? 'R' : 'T', n).length;
  // Carbs for one meal on a training/high day: regular meals share what pre, intra and post leave.
  function carbG(t, p, m, regular) {
    const lv = +p.peri || 0, L = PERI[lv] || PERI[0], each = (.9 - 2*L.pp) / regular;
    if (m.idx < 4) return r5(t.C * each);
    if (m.idx === 5) return r5(t.C * .10);
    return lv ? r5((t.C - regular*r5(t.C*each) - r5(t.C*.10)) / 2) : r5(t.C * L.pp);
  }
  const r1 = x => Math.round(x * 10) / 10;
  const food = (k, n) => FOODS[k].find(f => f.n === n) || FOODS[k][0];
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

  function targets(p) {
    const bmr = Math.round(10*p.weight + 6.25*p.height - 5*p.age + (p.sex === 'Male' ? 5 : -161));
    const tdee = Math.round(bmr * ACT[p.activity]);
    const pro = Math.round(SET.pro*p.weight), fat = Math.round(SET.fat*p.weight);
    let carb;
    if (p.goal === 'Bulk') carb = SET.bulkCarbs[p.bf];
    else carb = Math.max(0, Math.round((tdee - (p.goal === 'Cut' ? SET.cutDef : 0) - pro*4 - fat*9) / 4));
    carb = Math.max(0, carb + (p.carbAdj || 0));
    return {T:{P:pro,C:carb,F:fat}, R:{P:pro,C:Math.round(carb*(1-SET.restCarb)),F:fat}};
  }
  // One food line, exactly as the website sizes and counts it: grams give `macro` grams of the
  // food's main macro, and only that macro is counted (so totals match the app's targets).
  function line(f, k, macro) {
    const g = r5(macro / f.v * 100);
    return {f, k, g, macro, kcal: macro * (k === 'F' ? 9 : 4)};
  }
  function dayPlan(profile, choices, key) {
    const t = targets(profile)[key], meals = mealsFor(key, profile.meals), regular = meals.filter(m => m.idx < 4).length;
    return meals.map(m => {
      const i = m.idx, rows = [];
      ['P','C','F'].forEach((k, j) => {
        const macro = k === 'F' ? Math.round(t.F*m.s[2])
          : (k === 'C' && key !== 'R') ? carbG(t, profile, m, regular)
          : r5(t[k]*m.s[j]);
        if (!macro) return;
        const name = (choices && choices[key] && choices[key][i] && choices[key][i][k]) || m.d[j];
        const main = line(food(k, name), k, macro);
        rows.push(main);
        const alt = ALT[main.f.n];
        if (alt && k !== 'F') rows.push({...line(food(k, alt), k, macro), or: true});
      });
      const mains = rows.filter(r => !r.or);
      const sum = k => mains.filter(r => r.k === k).reduce((a, r) => a + r.macro, 0);
      return {m, rows, kcal: mains.reduce((a, r) => a + r.kcal, 0), P: sum('P'), C: sum('C'), F: sum('F')};
    });
  }

  const CSS = `
  @page{size:A4 landscape;margin:9mm 10mm}
  *{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}
  body{margin:0;font-family:Arial,Helvetica,'Segoe UI',sans-serif;color:#1E2A38;font-size:9.2px}
  .page{page-break-after:always;break-after:page;padding-top:2px}
  .page:last-child{page-break-after:auto;break-after:auto}
  .hd{display:grid;grid-template-columns:1fr auto 1fr;align-items:end;border-bottom:2px solid #2E4057;padding-bottom:6px;margin-bottom:7px}
  .hd .b{font-weight:800;font-size:15px;color:#1E2A38;letter-spacing:.01em}
  .hd .c{font-size:11.5px;text-align:center}
  .hd .r{text-align:right;font-weight:800;font-size:12.5px}
  .hd .r span{font-weight:700;font-family:'Geeza Pro','Arial',sans-serif}
  table{width:100%;border-collapse:separate;border-spacing:0}
  thead th{background:#2E4057;color:#fff;font-size:9.5px;font-weight:800;padding:6px 4px;text-align:center}
  td{padding:2.4px 5px;border-bottom:1px solid #E1E5EC;text-align:center;white-space:nowrap}
  tr.gap td{border:0;padding:0;height:4px;background:#fff}
  td.meal{background:#EEF1F6;font-weight:800;font-style:italic;font-size:10.5px;border:1px solid #D5DAE3;white-space:normal;line-height:1.35}
  td.meal .ar{font-style:normal;font-weight:400;font-size:10px;font-family:'Geeza Pro',Arial,sans-serif}
  td.food{text-align:right;font-weight:500;padding-right:8px}
  td.food .ar{font-family:'Geeza Pro',Arial,sans-serif}
  tr.or td{color:#8A93A3;font-style:italic;background:#EEF3FA}
  tr.or td.food{border-left:3px solid #B3261E}
  .orb{display:inline-block;background:#B3261E;color:#fff;font-style:normal;font-weight:800;font-size:8px;border-radius:3px;padding:1px 6px;margin-right:6px}
  td.mac,tr.or td.mac{font-weight:800;color:#fff;width:64px;font-style:normal}
  td.mP,tr.or td.mP{background:#2F80C0}td.mC,tr.or td.mC{background:#2E9E57}td.mF,tr.or td.mF{background:#E58A2B}
  tr.or td.val{color:#1E2A38;font-style:normal}
  td.val{font-weight:800;width:62px}
  td.tot{font-weight:800;font-size:11px;border-left:1px solid #E1E5EC;border-right:1px solid #E1E5EC;width:92px;background:#fff}
  td.note{text-align:left;color:#9AA3B2;font-style:italic;font-size:8.8px;width:170px;white-space:normal}
  td.note.tip{color:#2F80C0;font-weight:700}
  tr.totals td{background:#EEF1F6;font-weight:800;border-top:1px solid #C9D0DB;border-bottom:1px solid #C9D0DB;padding:6px 5px;font-size:10.5px}
  tr.totals td.lab{text-align:left;font-size:10.5px}
  .foot{margin-top:7px;font-size:8.8px;color:#8A93A3}
  .foot b{color:#2F80C0;font-style:normal}
  .foot i{font-style:italic}
  @media screen{body{background:#F3F4F7;padding:16px}.page{background:#fff;max-width:1120px;margin:0 auto 18px;padding:18px 22px;box-shadow:0 2px 12px rgba(0,0,0,.08)}
    .bar{max-width:1120px;margin:0 auto 12px;display:flex;gap:10px;align-items:center;font-family:Arial,sans-serif;font-size:13px;color:#555}
    .bar button{background:#0D1B2A;color:#fff;border:0;border-radius:10px;padding:10px 16px;font-weight:700;font-size:14px;cursor:pointer}}
  @media print{.bar{display:none}}`;

  function pageHtml(name, profile, choices, key) {
    const plan = dayPlan(profile, choices, key);
    const total = k => plan.reduce((a, m) => a + m[k], 0);
    const kcal = total('kcal');
    const who = `<b>${esc(name)}</b> · ${profile.weight} kg | ${profile.height} cm | ${profile.days} training days/week`;
    const title = key === 'T' ? `TRAINING DAY — ${kcal.toLocaleString('en-US')} kcal <span>يوم التدريب</span>`
                              : `REST DAY — ${kcal.toLocaleString('en-US')} kcal <span>يوم الراحة</span>`;
    let body = '';
    plan.forEach((pm, mi) => {
      const rows = pm.rows, n = rows.length;
      const macros = [['P','PRO',pm.P],['C','CHO',pm.C],['F','FAT',pm.F]].filter(x => x[2] > 0);
      if (mi) body += `<tr class="gap"><td colspan="12"></td></tr>`;
      rows.forEach((r, ri) => {
        const unit = r.f.unit || 'G';
        const foodCell = `${r.or ? '<span class="orb">OR</span>' : ''}<bdi class="ar" dir="rtl">${esc(r.f.a)}</bdi> / ${esc(r.f.n.toUpperCase())}`;
        const mac = macros[ri] ? `<td class="mac m${macros[ri][0]}">${macros[ri][1]}</td><td class="val">${macros[ri][2]} g</td>` : `<td></td><td></td>`;
        const note = ri === 0 && pm.m.tip ? `<td class="note tip">${esc(pm.m.tip)}</td>` : `<td class="note">${esc(r.f.how)}</td>`;
        body += `<tr class="${r.or ? 'or' : ''}">
          ${ri === 0 ? `<td class="meal" rowspan="${n}">${esc(pm.m.n[0].toUpperCase())}<br><bdi class="ar" dir="rtl">${esc(pm.m.n[1])}</bdi></td>` : ''}
          <td class="food">${foodCell}</td><td>${r.g}</td><td>${unit}</td><td>${r.kcal}</td>${['P','C','F'].map(k => `<td>${r.k === k ? r.macro : '—'}</td>`).join('')}
          ${mac}
          ${ri === 0 ? `<td class="tot" rowspan="${n}">${pm.kcal.toLocaleString('en-US')} kcal</td>` : ''}
          ${note}</tr>`;
      });
    });
    body += `<tr class="gap"><td colspan="12"></td></tr><tr class="totals"><td class="lab">DAILY TOTALS</td><td></td><td></td><td></td>
      <td>${kcal.toLocaleString('en-US')} kcal</td><td>${Math.round(total('P'))} g</td><td>${Math.round(total('C'))} g</td><td>${Math.round(total('F'))} g</td>
      <td></td><td></td><td style="font-size:8px;color:#8A93A3">MAIN LINES,<br>NOT OR ROWS</td><td style="text-align:left;font-size:8.8px;color:#8A93A3;font-weight:400">${profile.weight} kg | ${profile.height} cm | ${esc(profile.goal)}</td></tr>`;
    return `<section class="page">
      <div class="hd"><div class="b">ACHRAF AHMADI COACHING</div><div class="c">${who}</div><div class="r">${title}</div></div>
      <table><thead><tr><th style="width:105px">MEAL</th><th>FOOD</th><th>AMOUNT</th><th>UNIT</th><th>KCAL</th><th>PRO(g)</th><th>CHO(g)</th><th>FAT(g)</th><th>MACRO</th><th>VALUE</th><th>TOTAL</th><th>NOTES</th></tr></thead>
      <tbody>${body}</tbody></table>
      <div class="foot"><b>OR ROWS:</b> <i>Pick ONE line per slot: the main food or the OR food below it. Weights are raw or dry unless the note says otherwise. Totals use the main lines and match the plan in the app.</i></div>
    </section>`;
  }

  // Returns the full HTML document for the plan.
  function planHtml(name, profile, choices) {
    const p = {...profile, carbAdj: Number(profile.carbAdj) || 0, days: Number(profile.days) || 0};
    const pages = (p.days > 0 ? pageHtml(name, p, choices, 'T') : '') + pageHtml(name, p, choices, 'R');
    const file = `${String(name || 'Client').trim().replace(/\s+/g, '_')}_nutrition_${(p.goal === 'Cut' ? 'FAT_LOSS' : p.goal === 'Bulk' ? 'MUSCLE_GAIN' : String(p.goal || '').toUpperCase())}`;
    return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(file)}</title><style>${CSS}</style></head>
      <body><div class="bar"><button onclick="print()">⬇︎ Save as PDF</button><span>In the print window choose “Save as PDF”. On iPhone: Share → Print → pinch out → Save.</span></div>${pages}</body></html>`;
  }

  // Opens the plan in a new tab and starts the print dialog. Call from a click handler.
  function openPlanPdf(name, profile, choices) {
    const w = window.open('', '_blank');
    if (!w) { alert('Allow pop-ups for this page to download the PDF.'); return; }
    w.document.open(); w.document.write(planHtml(name, profile, choices)); w.document.close();
    setTimeout(() => { try { w.focus(); w.print(); } catch (e) {} }, 400);
  }

  window.DietPdf = { planHtml, openPlanPdf, dayPlan, targets, FOODS, TMEALS, RMEALS, mealsFor, mealCount };
})();
