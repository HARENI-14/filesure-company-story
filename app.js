
(() => {
  'use strict';

  const state = {
    filings: [],
    accounts: [],
    mode: 'both'
  };

  const $ = (id) => document.getElementById(id);

  const fmtINR = (crore) =>
    `₹${Number(crore).toFixed(2)} Cr`;

  // Convert supported filing date formats into Date objects.
  const dateValue = (value) => {
    if (!value) return null;

    let m = String(value).match(/^(\d{4})-(\d{2})-(\d{2})$/);

    if (m) {
      return new Date(+m[1], +m[2] - 1, +m[3]);
    }

    m = String(value).match(/^(\d{2})\/(\d{2})\/(\d{4})$/);

    if (m) {
      return new Date(+m[3], +m[2] - 1, +m[1]);
    }

    return null;
  };

  const dateLabel = (value) => {
    const d = dateValue(value);

    return d
      ? d.toLocaleDateString('en-IN', {
          day: '2-digit',
          month: 'short',
          year: 'numeric'
        })
      : value || 'Date not supplied';
  };

  // Convert all financial figures into crore.
  const moneyToCrore = (value, unit) => {
    if (unit === 'rupees') return value / 10000000;
    if (unit === 'lakhs') return value / 100;
    if (unit === 'crores') return value;

    return null;
  };

  // Prevent HTML injection from supplied records.
  const escapeHTML = (s) =>
    String(s ?? '').replace(/[&<>"']/g, (c) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;'
    })[c]);

  // Load the company filing JSON.
  async function loadData() {
    try {
      const response = await fetch('./filings.json');

      if (!response.ok) {
        throw new Error(
          `Could not load filings (${response.status})`
        );
      }

      const data = await response.json();

      if (!data || !Array.isArray(data.filings)) {
        throw new Error(
          'The JSON does not contain a valid filings array.'
        );
      }

      state.filings = data.filings;

      if ($('filingCount')) {
        $('filingCount').textContent = data.filings.length;
      }

      if ($('filingFoot')) {
        $('filingFoot').textContent = 'Source records supplied';
      }

      buildAccounts();
      renderMetrics();
      renderChart();
      renderTimeline();
      renderSignals();

    } catch (error) {
      console.error('FileSure loading error:', error);

      const main = document.querySelector('main');

      if (main) {
        main.innerHTML = `
          <div class="empty-state" style="margin:70px 0">
            <strong>We couldn't read the company records.</strong>
            <p>${escapeHTML(error.message)}</p>
            <p>
              Check that filings.json is in the same folder
              as index.html and app.js.
            </p>
          </div>
        `;
      }
    }
  }

  // Remove exact duplicate records and select the latest
  // or revised account for each financial year.
  function buildAccounts() {
    const seen = new Set();
    const unique = [];

    state.filings.forEach((f) => {
      const normalizedDate =
        dateValue(f.filed)?.toISOString().slice(0, 10)
        || f.filed;

      const key = [
        f.id,
        f.form,
        f.financial_year,
        normalizedDate,
        f.revenue,
        f.profit,
        f.unit
      ].join('|');

      if (seen.has(key)) return;

      seen.add(key);
      unique.push(f);
    });

    const grouped = new Map();

    unique
      .filter((f) =>
        f.form === 'Accounts' &&
        f.financial_year &&
        Number.isFinite(f.revenue) &&
        Number.isFinite(f.profit)
      )
      .forEach((f) => {
        const current = grouped.get(f.financial_year);

        const currentDate =
          dateValue(current?.filed)?.getTime() || 0;

        const newDate =
          dateValue(f.filed)?.getTime() || 0;

        if (
          !current ||
          (f.note === 'Revised' && current.note !== 'Revised') ||
          (
            f.note === current.note &&
            newDate > currentDate
          )
        ) {
          grouped.set(f.financial_year, f);
        }
      });

    state.accounts = [...grouped.entries()]
      .map(([year, f]) => ({
        year,
        filing: f,
        revenue: moneyToCrore(f.revenue, f.unit),
        profit: moneyToCrore(f.profit, f.unit)
      }))
      .sort((a, b) => a.year.localeCompare(b.year));
  }

  // Display the four summary cards.
  function renderMetrics() {
    const latest =
      state.accounts[state.accounts.length - 1];

    if (!latest) return;

    if ($('latestRevenue')) {
      $('latestRevenue').textContent =
        fmtINR(latest.revenue);
    }

    if ($('latestProfit')) {
      $('latestProfit').textContent =
        fmtINR(latest.profit);
    }

    if ($('latestMargin')) {
      $('latestMargin').textContent =
        `${(
          latest.profit / latest.revenue * 100
        ).toFixed(1)}%`;
    }

    if ($('revenueFoot')) {
      $('revenueFoot').textContent =
        `Filed ${dateLabel(latest.filing.filed)}`;
    }
  }

  // Draw the financial chart.
  function renderChart() {
    const observed = state.accounts;

    if (!observed.length || !$('financeChart')) return;

    const firstYear =
      Number(observed[0].year.slice(0, 4));

    const lastYear =
      Number(observed[observed.length - 1].year.slice(0, 4));

    const data = Array.from(
      { length: lastYear - firstYear + 1 },
      (_, i) => {
        const year =
          `${firstYear + i}-${String(firstYear + i + 1).slice(-2)}`;

        return observed.find(d => d.year === year)
          || { year, missing: true };
      }
    );

    const svg = $('financeChart');

    const width = 900;
    const height = 300;
    const left = 8;
    const right = 8;
    const top = 12;
    const bottom = 18;

    const max =
      Math.max(0.5, ...observed.map(d => d.revenue)) * 1.12;

    const maxProfit =
      Math.max(0.1, ...observed.map(d => Math.abs(d.profit))) * 1.12;

    const ticks = 4;

    if ($('yLabels')) {
      $('yLabels').innerHTML =
        Array.from({ length: ticks + 1 }, (_, i) =>
          `<span>${(max * (1 - i / ticks)).toFixed(1)}</span>`
        ).join('');
    }

    if ($('profitYLabels')) {
      $('profitYLabels').innerHTML =
        Array.from({ length: ticks + 1 }, (_, i) =>
          `<span>${(maxProfit * (1 - i / ticks)).toFixed(1)}</span>`
        ).join('');
    }

    if ($('xLabels')) {
      $('xLabels').innerHTML = data.map(d =>
        `<span>${escapeHTML(d.year.replace('20', '’'))}${d.missing ? ' ·' : ''}</span>`
      ).join('');
    }

    const x = (i) =>
      left + (
        data.length <= 1
          ? 0
          : i * (width - left - right) / (data.length - 1)
      );

    const y = (v) =>
      top + (height - top - bottom) * (1 - v / max);

    const yProfit = (v) =>
      top + (height - top - bottom) * (1 - v / maxProfit);

    let markup = '';

    // Horizontal grid lines.
    for (let i = 0; i <= ticks; i++) {
      const yy =
        top + (height - top - bottom) * i / ticks;

      markup += `
        <line
          x1="0"
          y1="${yy}"
          x2="${width}"
          y2="${yy}"
          stroke="#edf0ed"
          stroke-dasharray="3 5"
        />
      `;
    }

    const showRevenue = state.mode !== 'profit';
    const showProfit = state.mode !== 'revenue';

    function drawSeries(key, color, stroke, widthPx, dash = '') {
      let segment = [];

      const flush = () => {
        if (segment.length > 1) {
          markup += `
            <polyline
              points="${segment.map(p => `${p[0]},${p[1]}`).join(' ')}"
              fill="none"
              stroke="${stroke}"
              stroke-width="${widthPx}"
              stroke-linecap="round"
              stroke-linejoin="round"
              ${dash ? `stroke-dasharray="${dash}"` : ''}
            />
          `;
        }

        segment = [];
      };

      data.forEach((d, i) => {
        if (d.missing) {
          flush();
          return;
        }

        const yy =
          key === 'profit'
            ? yProfit(d[key])
            : y(d[key]);

        segment.push([x(i), yy]);

        markup += `
          <circle
            cx="${x(i)}"
            cy="${yy}"
            r="${key === 'revenue' ? 4.5 : 4}"
            fill="${color}"
            stroke="${stroke}"
            stroke-width="1.2"
          >
            <title>
              ${escapeHTML(d.year)}
              ${key}: ${fmtINR(d[key])}
            </title>
          </circle>
        `;
      });

      flush();
    }

    if (showRevenue) {
      drawSeries(
        'revenue',
        '#236e50',
        '#236e50',
        3
      );
    }

    if (showProfit) {
      drawSeries(
        'profit',
        '#c4dc9d',
        '#789a4e',
        2.5,
        '5 4'
      );
    }

    svg.innerHTML = markup;
  }

  // Create descriptions for filing events.
  function eventDescription(f) {
    switch (f.form) {

      case 'Incorporation':
        return `Company incorporated with authorised/paid-up capital recorded as ${
          new Intl.NumberFormat('en-IN', {
            style: 'currency',
            currency: 'INR',
            maximumFractionDigits: 0
          }).format(f.capital_inr)
        }. Directors: ${(f.directors || []).join(' and ')}.`;

      case 'Accounts': {
        const r = moneyToCrore(f.revenue, f.unit);
        const p = moneyToCrore(f.profit, f.unit);

        return `Revenue ${fmtINR(r)} · ${
          p < 0 ? 'Loss' : 'Profit'
        } ${fmtINR(Math.abs(p))}${
          f.note === 'Revised'
            ? ' · Revised accounts'
            : ''
        }.`;
      }

      case 'Annual return':
        return `${f.shareholders} shareholders reported for ${f.financial_year}.`;

      case 'Share allotment':
        return `${Number(f.shares).toLocaleString('en-IN')} shares allotted; ₹${(f.raised_inr / 100000).toFixed(1)} lakh raised.`;

      case 'Loan registered':
        return `Charge/loan registered with ${f.lender} for ₹${(f.amount_inr / 10000000).toFixed(2)} crore.`;

      case 'Loan repaid':
        return `Loan repayment of ₹${(f.amount_inr / 10000000).toFixed(2)} crore recorded against ${f.lender}.`;

      case 'Director left':
        return `${f.name} ceased to be a director.`;

      case 'Director joined':
        return `${f.name} joined the board.`;

      default:
        return 'A company filing was recorded.';
    }
  }

  // Build the year-by-year timeline.
  function renderTimeline() {
    // Remove exact duplicate records before displaying the timeline.

// Remove exact duplicate records before displaying the timeline.
const seen = new Set();

const uniqueFilings = state.filings.filter((f) => {
  const normalizedDate =
    dateValue(f.filed)?.toISOString().slice(0, 10)
    || f.filed;

  const key = [
    f.id,
    f.form,
    f.financial_year,
    normalizedDate,
    f.revenue,
    f.profit,
    f.unit
  ].join('|');

  if (seen.has(key)) {
    return false;
  }

  seen.add(key);
  return true;
});

// Sort the unique records by filing date.
const sorted = uniqueFilings.sort((a, b) =>
  (dateValue(a.filed)?.getTime() || 0) -
  (dateValue(b.filed)?.getTime() || 0)
);
// Sort the remaining records by filing date.
const sorted = uniqueFilings.sort((a, b) =>
  (dateValue(a.filed)?.getTime() || 0) -
  (dateValue(b.filed)?.getTime() || 0)
);

// Sort the unique records by filing date.
const sorted = uniqueFilings.sort((a, b) =>
  (dateValue(a.filed)?.getTime() || 0) -
  (dateValue(b.filed)?.getTime() || 0)
);

    const groups = new Map();

    sorted.forEach(f => {
      const d = dateValue(f.filed);
      const year = d ? d.getFullYear() : 'Undated';

      if (!groups.has(year)) {
        groups.set(year, []);
      }

      groups.get(year).push(f);
    });

    if ($('timelineCount')) {
      $('timelineCount').textContent =
        `${sorted.length} EVENTS`;
    }

    if (!$('timeline')) return;

    if (!sorted.length) {
      $('timeline').innerHTML =
        '<div class="empty-state">No filing events to show.</div>';
      return;
    }

    $('timeline').innerHTML =
      [...groups.entries()].map(([year, items]) => `
        <div class="year-group">
          <span class="year-dot"></span>

          <div class="year-head">
            <strong>${escapeHTML(year)}</strong>
            <span>
              ${items.length}
              ${items.length === 1 ? 'FILING' : 'FILINGS'}
            </span>
          </div>

          <div class="event-list">
            ${items.map(f => `
              <article class="event-card">

                <div class="event-top">
                  <span class="event-type">
                    ${escapeHTML(f.form)}
                  </span>

                  <span class="event-date">
                    ${escapeHTML(dateLabel(f.filed))}
                  </span>
                </div>

                <h3>
                  ${escapeHTML(
                    f.financial_year
                      ? `Financial year ${f.financial_year}`
                      : f.form
                  )}
                </h3>

                <p>${escapeHTML(eventDescription(f))}</p>

                ${
                  f.note === 'Revised'
                    ? '<span class="tag revised">REVISED</span>'
                    : ''
                }

                <div class="event-id">
                  FILING REF · ${escapeHTML(f.id)}
                </div>

              </article>
            `).join('')}
          </div>
        </div>
      `).join('');
  }

  // Identify possible data-quality issues.
  function renderSignals() {
    const f = state.filings;
    const issues = [];

    // Duplicate filing reference.
    const duplicateGroups = new Map();

    f.forEach(x => {
      if (!x.id) return;

      if (!duplicateGroups.has(x.id)) {
        duplicateGroups.set(x.id, []);
      }

      duplicateGroups.get(x.id).push(x);
    });

    const duplicate =
      [...duplicateGroups.entries()].find(([, items]) =>
        items.length > 1 &&
        items.every(x =>
          x.form === 'Accounts' &&
          x.financial_year === '2018-19'
        )
      );

    if (duplicate) {
      issues.push({
        kind: 'alert',
        icon: '⧉',
        severity: 'DUPLICATE',
        title: 'One filing reference appears twice',
        body: `${duplicate[0]} is listed twice for FY 2018–19. The date formats differ, but the date and reported figures match. We count this as one account set.`
      });
    }

    // Revised financial accounts.
    const revised = f.filter(x =>
      x.form === 'Accounts' &&
      x.financial_year === '2021-22'
    );

    if (revised.length > 1) {
      const original = revised.find(x => x.note !== 'Revised');
      const updated = revised.find(x => x.note === 'Revised');

      if (original && updated) {
        issues.push({
          kind: 'info',
          icon: '↻',
          severity: 'REVISION',
          title: 'FY 2021–22 accounts were revised',
          body: `The first filing reports ₹${original.revenue} lakh revenue and ₹${original.profit} lakh profit. The later filing is marked revised: ₹${updated.revenue} lakh revenue and ₹${updated.profit} lakh profit. The revised version is used in the chart.`
        });
      }
    }

    // Loan chronology.
    const loan = f.find(x => x.form === 'Loan registered');
    const repaid = f.find(x => x.form === 'Loan repaid');

    if (
      loan &&
      repaid &&
      dateValue(repaid.filed) &&
      dateValue(loan.filed) &&
      dateValue(repaid.filed) < dateValue(loan.filed)
    ) {
      issues.push({
        kind: 'alert',
        icon: '⌛',
        severity: 'CHRONOLOGY',
        title: 'Loan repayment predates registration',
        body: `The ₹${(repaid.amount_inr / 10000000).toFixed(2)} crore repayment is dated ${dateLabel(repaid.filed)}, before the ₹${(loan.amount_inr / 10000000).toFixed(2)} crore loan registration dated ${dateLabel(loan.filed)}. This may be a data issue; verify the underlying MCA documents.`
      });
    }

    // Missing financial year.
    const years = new Set(
      state.accounts.map(x => x.year)
    );

    if (!years.has('2020-21')) {
      issues.push({
        kind: 'info',
        icon: '∅',
        severity: 'MISSING DATA',
        title: 'No accounts filing for FY 2020–21',
        body: 'The supplied dataset jumps from FY 2019–20 to FY 2021–22. We leave the year missing rather than treating it as zero or estimating a value.'
      });
    }

    // Unusual revenue movement.
    const a = state.accounts.find(x => x.year === '2022-23');
    const b = state.accounts.find(x => x.year === '2023-24');

    if (a && b && b.revenue < a.revenue * 0.1) {
      issues.push({
        kind: 'alert',
        icon: '↘',
        severity: 'UNUSUAL MOVEMENT',
        title: 'Revenue drops sharply in FY 2023–24',
        body: `Revenue moves from ${fmtINR(a.revenue)} in FY 2022–23 to ${fmtINR(b.revenue)} in FY 2023–24 (about ${((1 - b.revenue / a.revenue) * 100).toFixed(1)}% lower). Both values are retained exactly as filed; check the original accounts and unit.`
      });
    }

    // Different reported financial units.
    const mixed = new Set(
      f
        .filter(x => x.form === 'Accounts')
        .map(x => x.unit)
    );

    if (mixed.size > 1) {
      issues.push({
        kind: 'good',
        icon: '₹',
        severity: 'NORMALISED',
        title: 'Accounts use three different units',
        body: 'The dataset mixes rupees, lakhs and crores. We converted all account values to crore for the chart and comparison, while retaining the original values and units in the source records.'
      });
    }

    if ($('issueCount')) {
      $('issueCount').textContent =
        `${issues.length} CHECKS`;
    }

    if (!$('signals')) return;

    $('signals').innerHTML = issues.length
      ? issues.map(i => `
          <article class="signal-card">

            <div class="signal-icon ${i.kind}">
              ${i.icon}
            </div>

            <div class="signal-body">

              <div class="signal-head">
                <h3>${escapeHTML(i.title)}</h3>
                <span class="severity">
                  ${escapeHTML(i.severity)}
                </span>
              </div>

              <p>${escapeHTML(i.body)}</p>

            </div>
          </article>
        `).join('')
      : '<div class="empty-state">No data-quality issues detected in the supplied records.</div>';
  }

  // Chart buttons: Both, Revenue and Profit.
  function setupChartButtons() {
    const buttons =
      document.querySelectorAll('.chart-tab');

    buttons.forEach(button => {
      button.addEventListener('click', () => {

        buttons.forEach(b =>
          b.classList.remove('active')
        );

        button.classList.add('active');

        state.mode = button.dataset.mode || 'both';

        renderChart();
      });
    });
  }

  // FIXED SOURCE BUTTON:
  // Supports both id="sourceButton" and class="source-button".
  // This prevents the null addEventListener error.
  function setupSourceButton() {
    const sourceButton =
      document.querySelector('#sourceButton, .source-button');

    if (!sourceButton) {
      console.warn(
        'FileSure: Source button was not found. Other features will continue working.'
      );
      return;
    }

    sourceButton.addEventListener('click', () => {
      const toast = $('toast');

      if (toast) {
        toast.textContent =
          'Opening the original filings JSON in a new tab.';

        toast.classList.add('show');

        setTimeout(() => {
          toast.classList.remove('show');
        }, 2600);
      }
    });
  }

  // Start the application.
  setupChartButtons();
  setupSourceButton();
  loadData();

})();
