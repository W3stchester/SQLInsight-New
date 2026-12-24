import test from 'node:test'
import assert from 'node:assert/strict'
import {
  formatModelName,
  formatModelShortName,
  formatThreshold,
  getExplanationMethodLabel,
} from './format'

test('formatModelName maps all five models and handles legacy/null values', () => {
  assert.equal(formatModelName('logistic_regression'), 'Logistic Regression')
  assert.equal(formatModelName('complement_nb'), 'Complement Naive Bayes')
  assert.equal(formatModelName('random_forest'), 'Random Forest')
  assert.equal(formatModelName('xgboost'), 'XGBoost')
  assert.equal(formatModelName('regex_baseline'), 'Regex Baseline')
  assert.equal(formatModelName('custom_model'), 'custom_model')
  assert.equal(formatModelName(null), null)
  assert.equal(formatModelName(undefined), null)
  assert.equal(formatModelName('   '), null)
})

test('formatModelShortName returns compact labels and em-dash for legacy rows', () => {
  assert.equal(formatModelShortName('logistic_regression'), 'LogReg')
  assert.equal(formatModelShortName('complement_nb'), 'CNB')
  assert.equal(formatModelShortName('random_forest'), 'RF')
  assert.equal(formatModelShortName('xgboost'), 'XGBoost')
  assert.equal(formatModelShortName('regex_baseline'), 'Regex')
  assert.equal(formatModelShortName(null), '—')
  assert.equal(formatModelShortName(''), '—')
})

test('formatThreshold formats finite values to two decimals and returns null otherwise', () => {
  assert.equal(formatThreshold(0.5), 't=0.50')
  assert.equal(formatThreshold(0.7), 't=0.70')
  assert.equal(formatThreshold(0.654), 't=0.65')
  assert.equal(formatThreshold(null), null)
  assert.equal(formatThreshold(undefined), null)
  assert.equal(formatThreshold(Number.NaN), null)
})

test('getExplanationMethodLabel reflects each model family accurately', () => {
  assert.equal(getExplanationMethodLabel('logistic_regression', 'scanner'), 'XAI - coef × x')
  assert.equal(getExplanationMethodLabel('xgboost', 'scanner'), 'XAI - TreeSHAP')
  assert.equal(getExplanationMethodLabel('xgboost', 'csv-batch'), 'XAI - Feature Importance')
  assert.equal(getExplanationMethodLabel('random_forest', 'scanner'), 'XAI - Feature Importance')
  assert.equal(getExplanationMethodLabel('regex_baseline', 'scanner'), 'Matched Rules')
  assert.equal(getExplanationMethodLabel(null, 'scanner'), 'XAI')
})
