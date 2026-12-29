import assert from 'node:assert/strict';
import test from 'node:test';
import {
  pickText,
  resolveInitialLanguage,
  translateCategory,
  translateChannelLabel,
  translateItemType,
  translateLaborLevel,
  translateOpLevel,
  translateScenarioDescription,
  translateScenarioLabel,
} from './i18n';

test('resolveInitialLanguage defaults to pt and accepts persisted es/pt', () => {
  assert.equal(resolveInitialLanguage(null), 'pt');
  assert.equal(resolveInitialLanguage(undefined), 'pt');
  assert.equal(resolveInitialLanguage(''), 'pt');
  assert.equal(resolveInitialLanguage('en'), 'pt');
  assert.equal(resolveInitialLanguage('pt'), 'pt');
  assert.equal(resolveInitialLanguage('es'), 'es');
});

test('pickText returns matching Portuguese or Spanish string', () => {
  assert.equal(pickText('pt', 'No bolso', 'En el bolsillo'), 'No bolso');
  assert.equal(pickText('es', 'No bolso', 'En el bolsillo'), 'En el bolsillo');
});

test('Domain label translators preserve Portuguese and map known labels to Spanish', () => {
  assert.equal(translateCategory('Doces Finos', 'pt'), 'Doces Finos');
  assert.equal(translateCategory('Doces Finos', 'es'), 'Dulces finos');
  assert.equal(translateCategory('Bolos e Tortas', 'es'), 'Pasteles y tortas');
  assert.equal(translateCategory('Minha Categoria', 'es'), 'Minha Categoria');

  assert.equal(translateChannelLabel('Varejo', 'pt'), 'Varejo');
  assert.equal(translateChannelLabel('Varejo', 'es'), 'Minorista');
  assert.equal(translateChannelLabel('Atacado', 'es'), 'Mayorista');
  assert.equal(translateChannelLabel('Sug. 70%', 'es'), 'Sug. 70%');

  assert.equal(translateOpLevel('leve', 'pt'), 'Leve');
  assert.equal(translateOpLevel('leve', 'es'), 'Ligera');
  assert.equal(translateLaborLevel('simples', 'es'), 'Simple');
  assert.equal(translateLaborLevel('comum', 'es'), 'Común');

  assert.equal(translateScenarioLabel('otimista', 'Otimista', 'es'), 'Optimista');
  assert.equal(translateScenarioLabel('pessimista', 'Pessimista', 'es'), 'Pesimista');
  assert.equal(
    translateScenarioDescription('pessimista', 'Imprevistos e limpeza extra', 'es'),
    'Imprevistos y limpieza extra'
  );
  assert.equal(translateItemType('embalagem', 'es'), 'Embalaje');
  assert.equal(translateItemType('embalagem', 'pt'), 'Embalagem');
});
