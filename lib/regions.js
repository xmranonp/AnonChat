'use strict';
// Exit regions: geographic groups of countries, offered next to the single countries in the exit list. A region uses every exit of
// its countries that are offered on their own (3 exits or more, never an excluded country), so it follows the same rule as a country.
// Geography, not politics: Europe is the continent (Turkey and Cyprus included), North America runs from Canada to Panama and the
// Caribbean, Asia-Pacific is Asia (the Middle East, the Caucasus and Central Asia too) and Oceania. South America has no region yet.

const LISTS = {
  'R-EU': 'AD AL AT AX BA BE BG BY CH CY CZ DE DK EE ES FI FO FR GB GG GI GR HR HU IE IM IS IT JE LI LT LU LV MC MD ME MK MT NL ' +
          'NO PL PT RO SE SI SJ SK SM TR UA VA XK',          // never RU or RS (lib/exitpolicy.js EXCLUDED_COUNTRIES)
  'R-NA': 'AG AI AW BB BL BM BQ BS BZ CA CR CU CW DM DO GD GL GP GT HN HT JM KN KY LC MF MQ MS MX NI PA PM PR SV SX TC TT US VC ' +
          'VG VI',
  'R-APAC': 'AE AF AM AS AU AZ BD BH BN BT CC CK CN CX FJ FM GE GU HK ID IL IN IO IQ IR JO JP KG KH KI KP KR KW KZ LA LB LK MH MM ' +
            'MN MO MP MV MY NC NF NP NR NU NZ OM PF PG PH PK PN PS PW QA SA SB SG SY TH TJ TK TL TM TO TV TW UM UZ VN VU WF WS YE',
  'R-AFRICA': 'AO BF BI BJ BW CD CF CG CI CM CV DJ DZ EG EH ER ET GA GH GM GN GQ GW KE KM LR LS LY MA MG ML MR MU MW MZ NA NE NG ' +
              'RE RW SC SD SH SL SN SO SS ST SZ TD TG TN TZ UG YT ZA ZM ZW',
};
// In the order they are listed. `short` is what the list shows before the name.
const REGIONS = Object.entries(LISTS).map(([code, s]) => ({ code, short: code.slice(2), countries: new Set(s.split(/\s+/).filter(Boolean)) }));
const BY_CODE = new Map(REGIONS.map((r) => [r.code, r]));
const isRegion = (code) => BY_CODE.has(code);
const regionOf = (code) => BY_CODE.get(code) || null;

module.exports = { REGIONS, isRegion, regionOf };
