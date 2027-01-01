import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSeedQuestions } from './seedQuestions';

test('PDF question bank contains all 360 questions across the 4 sections', () => {
  const questions = buildSeedQuestions();
  assert.equal(questions.length, 360);

  const bySection = {
    arduino_kit: questions.filter((q) => q.sectionId === 'arduino_kit'),
    ai_scientist: questions.filter((q) => q.sectionId === 'ai_scientist'),
    video_maker: questions.filter((q) => q.sectionId === 'video_maker'),
    it_science: questions.filter((q) => q.sectionId === 'it_science'),
  };

  assert.equal(bySection.arduino_kit.length, 80);
  assert.equal(bySection.ai_scientist.length, 80);
  assert.equal(bySection.video_maker.length, 80);
  assert.equal(bySection.it_science.length, 120);

  const seenIds = new Set<string>();
  const seenPromptsPerSection = new Map<string, Set<string>>();

  for (const q of questions) {
    assert.match(q.id, /^[a-zA-Z0-9_-]+$/);
    assert.equal(seenIds.has(q.id), false, `Duplicate ID: ${q.id}`);
    seenIds.add(q.id);

    assert.ok(q.prompt.trim().length >= 1 && q.prompt.length <= 800, `Prompt length out of bounds: ${q.id}`);
    assert.equal(q.options.length, 4);
    for (const opt of q.options) {
      assert.ok(opt.trim().length >= 1 && opt.length <= 300, `Option length out of bounds: ${q.id}`);
    }
    assert.ok([0, 1, 2, 3].includes(q.correctIndex), `Invalid correctIndex on ${q.id}`);

    const set = seenPromptsPerSection.get(q.sectionId) ?? new Set<string>();
    assert.equal(set.has(q.prompt), false, `Duplicate prompt in ${q.sectionId}: ${q.prompt}`);
    set.add(q.prompt);
    seenPromptsPerSection.set(q.sectionId, set);
  }
});
