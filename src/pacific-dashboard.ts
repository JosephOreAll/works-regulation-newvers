type PacificView = 'recent' | 'history' | 'bilateral' | 'activity';
type PacificMetric = 'plsci' | 'lsbci_media_3' | 'lsbci_min_3' | 'apn_teu' | 'apn_unidades' | 'apn_tm_contenedores' | 'apn_tm_total';
type PacificScale = 'level' | 'indexed' | 'relative' | 'loggap';
type PacificPort = {
  code: string; name: string; country: string; lat: number; lon: number;
  firstPeriod: string; lastPeriod: string; observations: number;
  values: Record<PacificMetric, (number | null)[]>;
};
type PacificHistory = {
  source: string; workbook: string; periods: string[]; recentPeriods: string[];
  counts: { integrated: number; recent: number; historicalBalanced: number; historicalEstimation: number };
  historicalCodes: string[]; transitionPeriods: string[]; ports: PacificPort[];
  countries: { code: string; name: string; values: Record<'lsbci_media_3' | 'lsbci_min_3', (number | null)[]> }[];
  sources: { plsci: string; lsbci: string; apn: string };
};
interface Window { __PACIFIC_DATA__?: PacificHistory }

const PACIFIC_UI = {
  view: 'recent' as PacificView, scale: 'level' as PacificScale,
  from: '2025T1', to: '2026T3', bilateralMetric: 'lsbci_media_3' as PacificMetric,
  activityMetric: 'apn_teu' as PacificMetric, compareCountry: 'Chile', activityCompare: 'PECLL'
};
let pacificEventsBound = false;

function pacificData(): PacificHistory { return window.__PACIFIC_DATA__!; }
function pacificMetric(): PacificMetric {
  return PACIFIC_UI.view === 'bilateral' ? PACIFIC_UI.bilateralMetric
    : PACIFIC_UI.view === 'activity' ? PACIFIC_UI.activityMetric : 'plsci';
}
function pacificMetricInfo(metric: PacificMetric) {
  const options: Record<PacificMetric, { label: string; unit: string; decimals: number }> = {
    plsci: { label: 'Conectividad portuaria (PLSCI)', unit: 'Puntos del índice PLSCI', decimals: 2 },
    lsbci_media_3: { label: 'Conectividad bilateral media', unit: 'LSBCI del país · índice de 0 a 1', decimals: 4 },
    lsbci_min_3: { label: 'Conectividad bilateral mínima', unit: 'LSBCI del país · índice de 0 a 1', decimals: 4 },
    apn_teu: { label: 'Contenedores movilizados', unit: 'TEU por trimestre completo', decimals: 0 },
    apn_unidades: { label: 'Contenedores físicos', unit: 'Unidades por trimestre completo', decimals: 0 },
    apn_tm_contenedores: { label: 'Carga en contenedores', unit: 'Toneladas métricas por trimestre completo', decimals: 0 },
    apn_tm_total: { label: 'Carga total movilizada', unit: 'Toneladas métricas por trimestre completo', decimals: 0 }
  };
  return options[metric];
}
function pacificPeriodLabel(period: string): string { return period.replace('T', ' T'); }
function pacificValue(value: number | null | undefined): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : NaN;
}
function pacificUniverse(): string[] {
  const data = pacificData();
  if (PACIFIC_UI.view === 'recent') return data.recentPeriods;
  if (PACIFIC_UI.view === 'bilateral') return data.periods.filter(q => q.endsWith('T1'));
  if (PACIFIC_UI.view === 'activity') {
    return data.periods.filter((_, i) => data.ports.some(p => Number.isFinite(pacificValue(p.values.apn_teu[i]))));
  }
  return data.periods;
}
function pacificPeriods(): string[] {
  const universe = pacificUniverse();
  if (!universe.includes(PACIFIC_UI.from)) PACIFIC_UI.from = universe[0];
  if (!universe.includes(PACIFIC_UI.to)) PACIFIC_UI.to = universe[universe.length - 1];
  if (PACIFIC_UI.from > PACIFIC_UI.to) PACIFIC_UI.to = PACIFIC_UI.from;
  return universe.filter(q => q >= PACIFIC_UI.from && q <= PACIFIC_UI.to);
}
function pacificPortValues(port: PacificPort, metric: PacificMetric, periods: string[]): number[] {
  const data = pacificData();
  const raw = metric.startsWith('lsbci_')
    ? data.countries.find(c => c.code === port.country)?.values[metric as 'lsbci_media_3' | 'lsbci_min_3']
    : port.values[metric];
  return periods.map(q => pacificValue(raw?.[data.periods.indexOf(q)]));
}
function pacificGeometricMean(codes: string[], periods: string[]): number[] {
  const data = pacificData();
  return periods.map(q => {
    const index = data.periods.indexOf(q);
    const values = codes.map(code => pacificValue(data.ports.find(p => p.code === code)?.values.plsci[index]));
    return values.length && values.every(v => Number.isFinite(v) && v > 0)
      ? Math.exp(values.reduce((sum, v) => sum + Math.log(v), 0) / values.length) : NaN;
  });
}
function pacificComparison(port: PacificPort, metric: PacificMetric, periods: string[]): { name: string; values: number[] } | null {
  const data = pacificData();
  if (PACIFIC_UI.view === 'bilateral') {
    const country = data.countries.find(c => c.code === PACIFIC_UI.compareCountry && c.code !== port.country);
    if (!country) return null;
    return { name: country.name, values: periods.map(q => pacificValue(country.values[metric as 'lsbci_media_3' | 'lsbci_min_3'][data.periods.indexOf(q)])) };
  }
  const code = PACIFIC_UI.view === 'activity' ? PACIFIC_UI.activityCompare : S.compare;
  if (code === 'group:4') return { name: 'Cuatro referentes extranjeros', values: pacificGeometricMean(['CLSAI', 'CLVAP', 'COBUN', 'ECGYE'], periods) };
  if (code === 'group:9') return { name: 'Nueve puertos históricos', values: pacificGeometricMean(data.historicalCodes.filter(c => c !== 'PECLL'), periods) };
  const other = data.ports.find(p => p.code === code && p.code !== port.code);
  return other ? { name: other.name, values: pacificPortValues(other, metric, periods) } : null;
}
function pacificChart(port: PacificPort, metric: PacificMetric, periods: string[]): string {
  const data = pacificData(), info = pacificMetricInfo(metric);
  const values = pacificPortValues(port, metric, periods), other = pacificComparison(port, metric, periods);
  const name = PACIFIC_UI.view === 'bilateral' ? COUNTRY_ES[port.country] || port.country : port.name;
  let series: Series[] = [{ name, values, color: '#b47b49' }];
  if (other) series.push({ ...other, color: '#254a62' });
  let unit = info.unit, title = metric === 'plsci' ? 'Conectividad marítima' : info.label;
  let explanation = '';
  if (PACIFIC_UI.scale === 'indexed') {
    const anchor = periods.findIndex((_, i) => series.every(s => Number.isFinite(s.values[i]) && s.values[i] > 0));
    if (anchor < 0) return '<p class="metric-explain" role="status">No hay un periodo común con datos positivos para establecer la base 100. Amplía el intervalo o cambia la comparación.</p>';
    series = series.map(s => ({ ...s, values: s.values.map((value, i) => i >= anchor && Number.isFinite(value) ? 100 * value / s.values[anchor] : NaN) }));
    unit = `${pacificPeriodLabel(periods[anchor])} = 100`;
    title = 'Evolución desde una base común';
    explanation = `Cada serie parte de 100 en ${pacificPeriodLabel(periods[anchor])}, el primer periodo común con datos en el intervalo. La escala compara variaciones, no niveles de conectividad o actividad.`;
  } else if ((PACIFIC_UI.scale === 'relative' || PACIFIC_UI.scale === 'loggap') && other) {
    const logarithm = PACIFIC_UI.scale === 'loggap';
    series = [{ name: `${name} / ${other.name}`, color: '#b47b49', values: values.map((value, i) => Number.isFinite(value) && value > 0 && Number.isFinite(other.values[i]) && other.values[i] > 0
      ? logarithm ? Math.log(value / other.values[i]) : 100 * value / other.values[i] : NaN) }];
    title = logarithm ? 'Brecha relativa de conectividad' : 'Conectividad como proporción del referente';
    unit = logarithm ? 'Logaritmo de la razón entre índices' : 'Porcentaje del índice del referente';
    explanation = logarithm ? 'Una brecha de cero indica igualdad de índices; un valor negativo sitúa al puerto por debajo de su referente.' : 'Un valor de 100 % indica igualdad de índices. La proporción no es una cuota de tráfico ni mide el traslado de carga entre puertos.';
  }
  if (!series.some(s => s.values.some(Number.isFinite))) {
    return '<p class="metric-explain" role="status">No hay registros para la selección actual. Los periodos sin información se mantienen vacíos; puedes ampliar el intervalo o seleccionar otro puerto.</p>';
  }
  const chart = chartHtml('pacific-port', {
    title, x: periods.map(pacificPeriodLabel), series, unit,
    file: `pacifico_${port.code.toLowerCase()}_${metric}_${PACIFIC_UI.scale}_${periods[0]}_${periods[periods.length - 1]}`
  });
  let coverage = '';
  if (metric === 'plsci') {
    coverage = `${port.name} tiene registros publicados entre ${pacificPeriodLabel(port.firstPeriod)} y ${pacificPeriodLabel(port.lastPeriod)}. Los periodos anteriores a su cobertura permanecen vacíos.`;
    if (S.compare === 'group:4') coverage += ' El referente es la media geométrica de San Antonio, Valparaíso, Buenaventura y Guayaquil.';
    if (S.compare === 'group:9') coverage += ' El referente reúne los nueve puertos con serie histórica completa distintos del Callao.';
  }
  return chart + (explanation ? `<p class="metric-explain">${esc(explanation)}</p>` : '')
    + (coverage ? `<p class="metric-explain">${esc(coverage)}</p>` : '');
}
function pacificComparisonOptions(port: PacificPort): { options: { name: string; value: string }[]; selected: string } {
  const data = pacificData();
  const none = { name: 'Sin comparación', value: '' };
  if (PACIFIC_UI.view === 'bilateral') return {
    options: [none, ...data.countries.filter(c => c.code !== port.country).map(c => ({ name: c.name, value: c.code }))],
    selected: PACIFIC_UI.compareCountry === port.country ? '' : PACIFIC_UI.compareCountry
  };
  if (PACIFIC_UI.view === 'activity') return {
    options: [none, ...data.ports.filter(p => p.country === 'Peru' && p.code !== port.code).map(p => ({ name: p.name, value: p.code }))],
    selected: PACIFIC_UI.activityCompare === port.code ? '' : PACIFIC_UI.activityCompare
  };
  return {
    options: [none, ...data.ports.filter(p => p.code !== port.code).map(p => ({ name: p.name, value: p.code })),
      { name: 'Cuatro referentes extranjeros', value: 'group:4' }, { name: 'Nueve puertos históricos', value: 'group:9' }],
    selected: S.compare === port.code ? '' : S.compare
  };
}
function pacificRanking(port: PacificPort, metric: PacificMetric): string {
  const data = pacificData(), info = pacificMetricInfo(metric);
  const sortValue = (v: number) => Number.isFinite(v) ? v : -Infinity;
  if (PACIFIC_UI.view === 'bilateral') {
    const rows = data.countries.map(c => ({ ...c, value: pacificValue(c.values[metric as 'lsbci_media_3' | 'lsbci_min_3'][data.periods.indexOf(S.quarter)]) }))
      .sort((a, b) => sortValue(b.value) - sortValue(a.value));
    return `<div class="detail-table"><h3>Países en ${esc(pacificPeriodLabel(S.quarter))}</h3><div class="ports-table">${rows.map(c => `<button data-pacific-country-pick="${esc(c.code)}" class="port-line ${c.code === port.country ? 'active' : ''}"><span>${esc(c.name)}</span><strong>${Number.isFinite(c.value) ? num(c.value, info.decimals) : 'Sin dato'}</strong>${ico('right', 14)}</button>`).join('')}</div></div>`;
  }
  const rows = data.ports.filter(p => (!S.country || p.country === S.country) && (PACIFIC_UI.view !== 'activity' || p.country === 'Peru'))
    .map(p => ({ ...p, value: pacificPortValues(p, metric, [S.quarter])[0] }))
    .sort((a, b) => sortValue(b.value) - sortValue(a.value));
  return `<div class="detail-table"><h3>Puertos en ${esc(pacificPeriodLabel(S.quarter))}</h3><div class="ports-table">${rows.map(p => `<button data-port-pick="${esc(p.code)}" class="port-line ${p.code === port.code ? 'active' : ''}"><span>${esc(p.name)}</span><strong>${Number.isFinite(p.value) ? num(p.value, info.decimals) : 'Sin dato'}</strong>${ico('right', 14)}</button>`).join('') || '<p class="metric-explain">La base APN contiene registros de Chancay, Callao y Paita. Selecciona Perú en el mapa para consultarlos.</p>'}</div></div>`;
}
function pacificDashboardPanel(): string {
  if (!window.__PACIFIC_DATA__) return '<div class="detail-content"><p class="metric-explain" role="status">No se pudo cargar la base de PACÍFICO. Actualiza la página para volver a intentarlo.</p></div>';
  const data = pacificData(), port = data.ports.find(p => p.code === S.port) || data.ports[0];
  const periods = pacificPeriods(), universe = pacificUniverse(), metric = pacificMetric(), info = pacificMetricInfo(metric);
  if (!periods.includes(S.quarter)) S.quarter = periods[periods.length - 1];
  const values = pacificPortValues(port, metric, periods), current = values[periods.indexOf(S.quarter)];
  const initial = values.findIndex((value, i) => periods[i] <= S.quarter && Number.isFinite(value) && value > 0);
  const change = initial >= 0 && Number.isFinite(current) ? 100 * (current / values[initial] - 1) : NaN;
  const comparison = pacificComparisonOptions(port);
  if (!comparison.selected && (PACIFIC_UI.scale === 'relative' || PACIFIC_UI.scale === 'loggap')) PACIFIC_UI.scale = 'level';
  const periodOptions = universe.map(q => ({ name: pacificPeriodLabel(q), value: q }));
  const country = COUNTRY_ES[port.country] || port.country;
  const modeOptions = [
    { name: 'Conectividad reciente', value: 'recent' }, { name: 'Trayectoria histórica', value: 'history' },
    { name: 'Conectividad bilateral', value: 'bilateral' }, { name: 'Actividad portuaria', value: 'activity' }
  ];
  const metricOptions = PACIFIC_UI.view === 'bilateral'
    ? [{ name: 'LSBCI medio', value: 'lsbci_media_3' }, { name: 'LSBCI mínimo', value: 'lsbci_min_3' }]
    : PACIFIC_UI.view === 'activity' ? [
      { name: 'Contenedores (TEU)', value: 'apn_teu' }, { name: 'Contenedores físicos', value: 'apn_unidades' },
      { name: 'Carga en contenedores', value: 'apn_tm_contenedores' }, { name: 'Carga total', value: 'apn_tm_total' }
    ] : [{ name: 'PLSCI', value: 'plsci' }];
  const scales = [{ name: 'Valores observados', value: 'level' }, { name: 'Base común = 100', value: 'indexed' },
    ...(metric === 'plsci' && comparison.selected ? [{ name: 'Proporción del referente', value: 'relative' }, { name: 'Brecha logarítmica', value: 'loggap' }] : [])];
  const description = PACIFIC_UI.view === 'bilateral'
    ? `El LSBCI corresponde a ${country}, no al puerto. Resume sus conexiones bilaterales con los otros tres países de la muestra. La base sólo contiene el primer trimestre de cada año; no se completan los demás trimestres.`
    : PACIFIC_UI.view === 'activity'
      ? 'Registros APN de Perú para 2025. Los totales incluyen únicamente trimestres con tres meses completos; las unidades físicas corresponden a contenedores.'
      : 'El PLSCI de UNCTAD resume la integración del puerto en los servicios regulares de transporte marítimo de contenedores. No mide volumen de carga, tarifas ni ingresos.';
  const currentLabel = PACIFIC_UI.view === 'bilateral' ? `${info.label} de ${country}` : info.label;
  const records = values.filter(Number.isFinite).length;
  const datasetLink = `<a class="outline-btn" href="./docs/data/database_pacificports.xlsx" download="database_pacificports.xlsx">${ico('down', 15)} Base de datos</a>`;
  return `<div class="detail-content">
    <div class="detail-heading port-with-photo">${portPicture(port.code)}<div><span class="detail-type">${esc(country)}</span><h2>${esc(port.name)}</h2></div></div>
    <div class="double-select"><label>Vista<select id="pacific-view">${selectOptions(modeOptions, PACIFIC_UI.view)}</select></label><label>Indicador<select id="pacific-metric">${selectOptions(metricOptions, metric)}</select></label></div>
    <div class="metric-grid"><div><span>${esc(currentLabel)} — ${esc(pacificPeriodLabel(S.quarter))}</span><strong>${Number.isFinite(current) ? num(current, info.decimals) : 'Sin dato'}</strong></div><div><span>${initial >= 0 ? `Variación desde ${esc(pacificPeriodLabel(periods[initial]))}` : 'Variación en el intervalo'}</span><strong>${Number.isFinite(change) ? `${change > 0 ? '+' : ''}${num(change, 1)} %` : '—'}</strong></div></div>
    <p class="metric-explain">${esc(description)}</p>
    <div class="double-select"><label>Desde<select id="pacific-from">${selectOptions(periodOptions, PACIFIC_UI.from)}</select></label><label>Hasta<select id="pacific-to">${selectOptions(periodOptions, PACIFIC_UI.to)}</select></label></div>
    <div class="double-select"><label>${PACIFIC_UI.view === 'bilateral' ? 'Observación (T1)' : 'Trimestre observado'}<select id="pacific-quarter">${selectOptions(periods.map(q => ({ name: pacificPeriodLabel(q), value: q })), S.quarter)}</select></label><label>Comparar con<select id="pacific-compare">${selectOptions(comparison.options, comparison.selected)}</select></label></div>
    <div class="double-select"><label>Escala del gráfico<select id="pacific-scale">${selectOptions(scales, PACIFIC_UI.scale)}</select></label></div>
    ${pacificChart(port, metric, periods)}
    <div class="compact-facts"><div><span>Observaciones del ${PACIFIC_UI.view === 'bilateral' ? 'país' : 'puerto'} en el intervalo</span><strong>${records} de ${periods.length}</strong></div><div><span>Periodo mostrado</span><strong>${esc(pacificPeriodLabel(periods[0]))} – ${esc(pacificPeriodLabel(periods[periods.length - 1]))}</strong></div></div>
    ${pacificRanking(port, metric)}
    <p class="metric-explain">Fuente: ${PACIFIC_UI.view === 'activity' ? 'APN, registros de 2025' : PACIFIC_UI.view === 'bilateral' ? 'UNCTAD, LSBCI' : 'UNCTAD, PLSCI'}. Base proporcionada por los autores. Las celdas sin datos se conservan vacías en la exportación.</p>
    ${datasetLink}
  </div>`;
}

function bindPacificDashboard(): void {
  if (pacificEventsBound) return;
  pacificEventsBound = true;
  document.addEventListener('change', event => {
    if (S.project !== 'pacifico' || S.view !== 'dashboard' || !window.__PACIFIC_DATA__) return;
    const target = event.target as HTMLSelectElement;
    if (!target.id.startsWith('pacific-')) return;
    const value = target.value;
    if (target.id === 'pacific-view') {
      if (!['recent', 'history', 'bilateral', 'activity'].includes(value)) return;
      PACIFIC_UI.view = value as PacificView;
      PACIFIC_UI.scale = 'level';
      const universe = pacificUniverse();
      PACIFIC_UI.from = universe[0]; PACIFIC_UI.to = universe[universe.length - 1];
      S.quarter = PACIFIC_UI.to;
    } else if (target.id === 'pacific-metric') {
      if (PACIFIC_UI.view === 'bilateral' && ['lsbci_media_3', 'lsbci_min_3'].includes(value)) PACIFIC_UI.bilateralMetric = value as PacificMetric;
      if (PACIFIC_UI.view === 'activity' && ['apn_teu', 'apn_unidades', 'apn_tm_contenedores', 'apn_tm_total'].includes(value)) PACIFIC_UI.activityMetric = value as PacificMetric;
    } else if (target.id === 'pacific-from') {
      if (!pacificUniverse().includes(value)) return;
      PACIFIC_UI.from = value;
      if (value > PACIFIC_UI.to) PACIFIC_UI.to = value;
    } else if (target.id === 'pacific-to') {
      if (!pacificUniverse().includes(value)) return;
      PACIFIC_UI.to = value;
      if (value < PACIFIC_UI.from) PACIFIC_UI.from = value;
    } else if (target.id === 'pacific-quarter') {
      if (!pacificPeriods().includes(value)) return;
      S.quarter = value;
    } else if (target.id === 'pacific-compare') {
      if (PACIFIC_UI.view === 'bilateral') PACIFIC_UI.compareCountry = value;
      else if (PACIFIC_UI.view === 'activity') PACIFIC_UI.activityCompare = value;
      else S.compare = value;
    } else if (target.id === 'pacific-scale') {
      if (!['level', 'indexed', 'relative', 'loggap'].includes(value)) return;
      PACIFIC_UI.scale = value as PacificScale;
    } else return;
    rerenderPartial();
  });
  document.addEventListener('click', event => {
    if (S.project !== 'pacifico' || S.view !== 'dashboard') return;
    const target = (event.target as HTMLElement).closest<HTMLElement>('[data-pacific-country-pick]');
    if (target) updateSelection(target.dataset.pacificCountryPick);
  });
}
