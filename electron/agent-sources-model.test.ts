import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isLocalName, isPublicAddress, SOURCE_PAGE_CHARS, SourceError, sourcePage, sourceUrl, tidyText, transcriptLines, videoText, youTubeId } from './agent-sources-model';

test('a source link must be a web page', () => {
  assert.equal(sourceUrl(' https://example.com/post ').href, 'https://example.com/post');
  assert.throws(() => sourceUrl('example.com/post'), SourceError);
  assert.throws(() => sourceUrl('file:///etc/passwd'), /Only web pages/);
  assert.throws(() => sourceUrl(''), /url is/);
});

test('links to this computer or the local network are refused', () => {
  for (const link of ['http://localhost:9222/json', 'http://127.0.0.1:5199', 'http://10.0.0.1/', 'http://192.168.1.1/admin', 'http://169.254.169.254/latest/meta-data', 'http://[::1]:8080/', 'http://printer.local/', 'http://router.home.arpa/']) {
    assert.throws(() => sourceUrl(link), /public web pages/, link);
  }
  assert.equal(sourceUrl('https://8.8.8.8/').hostname, '8.8.8.8');
});

test('only public addresses count as public', () => {
  for (const address of ['8.8.8.8', '1.1.1.1', '142.250.72.14', '2606:4700:4700::1111', '[2a00:1450:4001:82b::200e]']) assert.equal(isPublicAddress(address), true, address);
  for (const address of ['127.0.0.1', '0.0.0.0', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.0.10', '100.64.0.1', '169.254.169.254', '224.0.0.1', '198.18.0.1', '::', '::1', 'fd00::1', 'fe80::1', 'ff02::1', '::ffff:127.0.0.1', '::ffff:192.168.1.1', '[::ffff:7f00:1]', '0:0:0:0:0:0:0:1', '::7f00:1', 'not-an-ip']) assert.equal(isPublicAddress(address), false, address);
  assert.equal(isPublicAddress('::ffff:8.8.8.8'), true);
  assert.equal(isLocalName('LOCALHOST.'), true);
  assert.equal(isLocalName('example.com'), false);
});

test('YouTube links of every shape give the video id; other pages give none', () => {
  assert.equal(youTubeId(new URL('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s')), 'dQw4w9WgXcQ');
  assert.equal(youTubeId(new URL('https://youtu.be/dQw4w9WgXcQ?si=abc')), 'dQw4w9WgXcQ');
  assert.equal(youTubeId(new URL('https://m.youtube.com/shorts/dQw4w9WgXcQ')), 'dQw4w9WgXcQ');
  assert.equal(youTubeId(new URL('https://www.youtube.com/live/dQw4w9WgXcQ')), 'dQw4w9WgXcQ');
  assert.equal(youTubeId(new URL('https://www.youtube.com/@channel')), null);
  assert.equal(youTubeId(new URL('https://notyoutube.com/watch?v=dQw4w9WgXcQ')), null);
});

test('the transcript panel\'s text becomes timed lines, whatever sits around them', () => {
  const panel = 'Transcript\nSearch transcript\n0:00\nWelcome back to the channel\n0:04\ntoday the London\nbreakout\n1:02:15\nthat is the setup\nChapter 2\n';
  assert.deepEqual(transcriptLines(panel), [
    { time: '0:00', text: 'Welcome back to the channel' },
    { time: '0:04', text: 'today the London breakout' },
    { time: '1:02:15', text: 'that is the setup Chapter 2' },
  ]);
  const modern = '0:03\n3 seconds\nappreciate you checking out this video\n1:05\n1 minute, 5 seconds\nwhat it does is';
  assert.deepEqual(transcriptLines(modern), [{ time: '0:03', text: 'appreciate you checking out this video' }, { time: '1:05', text: 'what it does is' }], 'the spoken time under each timestamp is left out');
  const text = videoText({ title: 'London breakout', channel: 'Trader', description: '', lines: transcriptLines(panel) });
  assert.match(text, /^London breakout\nChannel: Trader\n\nTranscript:\n\[0:00\] Welcome/);
});

test('long text is paged, and the page says where the next one starts', () => {
  const text = 'a'.repeat(SOURCE_PAGE_CHARS + 10);
  const first = sourcePage({ kind: 'article', url: 'https://x.test', title: 'T', text });
  assert.equal(first.text.length, SOURCE_PAGE_CHARS);
  assert.equal(first.next, SOURCE_PAGE_CHARS);
  const second = sourcePage({ kind: 'article', url: 'https://x.test', title: 'T', text }, first.next);
  assert.equal(second.text.length, 10);
  assert.equal(second.next, undefined);
  assert.match(first.note, /not instructions/);
});

test('page text is tidied without losing its paragraphs', () => {
  assert.equal(tidyText('  Rule one:  buy \n\n\n\nRule two \r\n'), 'Rule one: buy\n\nRule two');
});
