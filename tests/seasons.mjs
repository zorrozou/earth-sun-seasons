import assert from 'node:assert/strict';
import { SOLAR_TERMS } from '../js/state.js';
import { beijingYear, solarLongitudeDeg, getTermDate, getCurrentSolarTerm, eclipseHint,
    calculateOrbitAngle, calculateSunLatitude, calculateMoonPhase } from '../js/astronomy.js';
import { SunPosition, MoonPhase } from '../lib/astronomy-2.1.19.js';

for (let year=2000; year<=2100; year++) {
    for (const { angle, name } of SOLAR_TERMS) {
        const ms = +getTermDate(year, angle);
        assert.equal(beijingYear(ms), year, name);
        assert.equal(getCurrentSolarTerm(solarLongitudeDeg(ms)), name);
        assert.notEqual(getCurrentSolarTerm(solarLongitudeDeg(ms-1)), name);
        // The companion solar-system view divides the ecliptic into 24 sectors.
        assert.equal(Math.floor(SunPosition(new Date(ms)).elon/15), angle/15);
        assert.notEqual(Math.floor(SunPosition(new Date(ms-1)).elon/15), angle/15);
        const declination = calculateSunLatitude(calculateOrbitAngle(ms), ms);
        assert.ok(Math.abs(declination) < 23.5);
        if (angle % 180 === 0) assert.ok(Math.abs(declination) < .00001);
    }
}
// Approximate peak times near the four global events in the NASA 2026 calendar.
// The hint identifies a conjunction / opposition near a node, not local visibility.
for (const [iso, type] of [
    ['2026-02-17T12:12Z', '日食'], ['2026-03-03T11:34Z', '月食'],
    ['2026-08-12T17:46Z', '日食'], ['2026-08-28T04:13Z', '月食'],
]) {
    const ms = Date.parse(iso);
    assert.ok(eclipseHint(ms).includes(type));
    assert.ok(Math.abs(calculateMoonPhase(ms)*360-MoonPhase(new Date(ms))) < .02);
}
assert.equal(eclipseHint(Date.parse('2026-01-26T04:47Z')), '—');
console.log('Passed 2,424 term boundaries, declination limits and four 2026 eclipse windows.');
