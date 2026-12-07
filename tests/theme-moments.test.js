import test from 'node:test';
import assert from 'node:assert/strict';
import {MilestoneTracker} from '../src/ui/fx/milestones.ts';
import {DEFAULT_MOMENTS, MILESTONE_LABELS, MOMENTS, momentsFor} from '../src/ui/fx/moments-config.ts';
import {VOICES, cueNotes} from '../src/ui/fx/sound.ts';
import {THEME_SKINS} from '../src/ui/theme-skins.ts';
import {DEFAULT_READING_PREFS, normalizePrefs} from '../src/ui/reading-prefs.ts';

function watch(tracker, from, to, duration, step = 0.25, options = {}) {
  const fired = [];
  for (let t = from; t <= to + 1e-9; t += step) {
    const m = tracker.update(t, duration, options);
    if (m) fired.push(m);
  }
  return fired;
}

test('milestones fire once each while watching straight through', () => {
  const tracker = new MilestoneTracker('v');
  assert.deepEqual(watch(tracker, 0, 100, 100), [25, 50, 75, 100]);
  assert.deepEqual(watch(tracker, 0, 100, 100), [], 'replaying never repeats them');
});

test('seeking, resuming mid-lecture and paused scrubbing never celebrate', () => {
  const resumed = new MilestoneTracker('v');
  assert.equal(resumed.update(62, 100), null, 'first sample at 62% (resume) is silent');
  assert.ok(resumed.reached(25) && resumed.reached(50));
  assert.deepEqual(watch(resumed, 62, 80, 100), [75], 'later progress still celebrates');

  const seeker = new MilestoneTracker('v');
  watch(seeker, 0, 10, 100);
  assert.equal(seeker.update(60, 100), null, 'a forward jump marks 25/50 without a burst');
  assert.equal(seeker.update(61, 100), null);

  const paused = new MilestoneTracker('v');
  paused.update(24, 100, {playing: false});
  assert.equal(paused.update(26, 100, {playing: false}), null, 'dragging while paused is not watching');

  const probed = new MilestoneTracker('v');
  assert.equal(probed.update(100, 100, {playing: false, ended: true}), null, 'a paused probe at the end (reports ended)');
  assert.ok(!probed.reached(25), 'uses up nothing');
  assert.deepEqual(watch(probed, 0, 30, 100), [25]);

  const scrubbedThenPlayed = new MilestoneTracker('v');
  scrubbedThenPlayed.update(60, 100, {playing: false});
  assert.equal(scrubbedThenPlayed.update(60.25, 100), null, 'playing on from a paused seek does not celebrate what was skipped');

  const fast = new MilestoneTracker('v');
  fast.update(24, 100, {rate: 2});
  assert.equal(fast.update(26.5, 100, {rate: 2}), 25, 'faster playback has a wider step allowance');
});

test('the ended event completes the lecture without needing the last half percent', () => {
  const tracker = new MilestoneTracker('v');
  watch(tracker, 0, 98, 100);
  assert.equal(tracker.update(98.2, 100, {playing: false, ended: true}), 100, 'the final sample is already paused');
  assert.equal(new MilestoneTracker().update(0, 0), null, 'unknown duration is ignored');
});

test('every theme has moments: press style, burst, sound pack and original end-screen copy', () => {
  for (const skin of THEME_SKINS) {
    const moments = MOMENTS[skin.id];
    assert.ok(moments, skin.id);
    assert.ok(VOICES[moments.sound], skin.id + ' sound pack');
    assert.ok(moments.burst.count > 0 && moments.burst.count <= 18, skin.id + ' burst stays small');
    assert.ok(moments.end.eyebrow && moments.end.title);
    assert.doesNotMatch(JSON.stringify(moments), /url\(|https?:/);
  }
  assert.equal(momentsFor('nope'), DEFAULT_MOMENTS);
  assert.equal(momentsFor('gotham-noir').end.eyebrow, 'Case closed');
  assert.deepEqual(Object.keys(MILESTONE_LABELS).map(Number), [25, 50, 75, 100]);
});

test('sound cues are short, ordered and within the audible UI range', () => {
  for (const pack of Object.keys(VOICES)) {
    for (const cue of ['click', 'milestone', 'complete', 'error']) {
      const notes = cueNotes(pack, cue);
      assert.ok(notes.length >= 1 && notes.length <= 4, pack + ' ' + cue);
      const end = Math.max(...notes.map(n => n.at + n.length));
      assert.ok(end <= 1.7, `${pack} ${cue} lasts ${end}s`);
      assert.ok(notes.every(n => n.freq >= 80 && n.freq <= 4200));
    }
    assert.equal(cueNotes(pack, 'complete').length, cueNotes(pack, 'milestone').length + 1);
  }
});

test('motivation and sounds prefs default to on and off and normalise safely', () => {
  assert.equal(DEFAULT_READING_PREFS.motivation, true);
  assert.equal(DEFAULT_READING_PREFS.sounds, false);
  assert.deepEqual(
    (({motivation, sounds, soundVolume}) => ({motivation, sounds, soundVolume}))(normalizePrefs({motivation: false, sounds: true, soundVolume: 0.4})),
    {motivation: false, sounds: true, soundVolume: 0.4});
  const junk = normalizePrefs({motivation: 'no', sounds: 'yes', soundVolume: 7});
  assert.equal(junk.motivation, true);
  assert.equal(junk.sounds, false);
  assert.equal(junk.soundVolume, DEFAULT_READING_PREFS.soundVolume);
});
