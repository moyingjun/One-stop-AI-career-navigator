import { expect, it } from 'vitest'
import { hasAssessment, isScore, INTERVIEW_INDICATORS, RESUME_INDICATORS } from '../../utils/radarMapping.js'

it('retains recorded zeros and checks only dimensions for the selected assessment', () => {
  const scores = Object.fromEntries(INTERVIEW_INDICATORS.map(({ key }) => [key, 0]))
  expect(hasAssessment(JSON.stringify(scores), INTERVIEW_INDICATORS)).toBe(true)
  expect(hasAssessment(scores, RESUME_INDICATORS)).toBe(false)
})

it('keeps partial assessment values separate from missing scores', () => {
  const scores = { keywordMatch: '0', experienceQuality: 62 }
  expect(hasAssessment(scores, RESUME_INDICATORS)).toBe(true)
  expect(RESUME_INDICATORS.map(({ key }) => isScore(scores[key]))).toEqual([
    true, true, false, false, false, false
  ])
})

it('rejects empty and malformed scores', () => {
  for (const value of [null, undefined, '', '  ', false, {}, [], NaN, Infinity]) {
    expect(isScore(value)).toBe(false)
  }
  expect(hasAssessment('{', INTERVIEW_INDICATORS)).toBe(false)
})
