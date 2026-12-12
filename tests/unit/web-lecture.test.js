import test from 'node:test';
import assert from 'node:assert/strict';
import {
  lectureId,
  lectureSource,
  webLectureId,
  webLectureUrl,
} from '../../src/extension/backend/domain/lecture-source.ts';
import {videoLink} from '../../src/extension/backend/domain/transcript.ts';

test('other web pages get a lecture id from their address; adapted sites and non-web pages do not', () => {
  const id = webLectureId(new URL('https://learn.example.com/course/5?lesson=2#t=40'));
  assert.equal(id, 'web:https://learn.example.com/course/5?lesson=2');
  assert.equal(lectureSource(id), 'web');
  assert.equal(videoLink(id, 40), 'https://learn.example.com/course/5?lesson=2');
  assert.equal(lectureId(new URL('https://learn.example.com/course/5')), null);
  for (const url of [
    'https://www.youtube.com/feed',
    'https://www.udemy.com/course/aws/',
    'chrome://extensions',
    'file:///tmp/a.html',
  ]) {
    assert.equal(webLectureId(new URL(url)), null, url);
  }
});

test('a web lecture id never turns into a non-web link', () => {
  for (const id of ['web:javascript:alert(1)', 'web:data:text/html,x', 'web:', 'abc'])
    assert.equal(webLectureUrl(id), null, id);
});
