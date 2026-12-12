import test from 'node:test';
import assert from 'node:assert/strict';
import {splitLessonNumber, tidyLectureTitle} from '../../src/extension/ui/features/player/lecture-title.ts';

test('tidyLectureTitle strips downloader junk from file-name titles', () => {
  assert.equal(tidyLectureTitle('0008_Intermediate_Part_1--[TutFlix.ORG]--'), '8 Intermediate Part 1');
  assert.equal(tidyLectureTitle('Intro (www.example.com)'), 'Intro');
  assert.equal(tidyLectureTitle('01 Arrays'), '1 Arrays');
  assert.equal(tidyLectureTitle('C++ [Part 2] basics'), 'C++ [Part 2] basics');
  assert.equal(tidyLectureTitle('___'), '___');
});

test('splitLessonNumber pulls a lesson number but not years or resolutions', () => {
  assert.deepEqual(splitLessonNumber('8 Intermediate Part 1'), {lesson: 8, text: 'Intermediate Part 1'});
  assert.deepEqual(splitLessonNumber('01. Arrays'), {lesson: 1, text: 'Arrays'});
  assert.deepEqual(splitLessonNumber('2024 review'), {lesson: null, text: '2024 review'});
  assert.deepEqual(splitLessonNumber('1080p demo'), {lesson: null, text: '1080p demo'});
  assert.deepEqual(splitLessonNumber('Arrays'), {lesson: null, text: 'Arrays'});
});
