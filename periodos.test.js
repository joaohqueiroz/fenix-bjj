// Testes das regras de negócio de Períodos Avaliativos.
// Extrai o bloco <PERIODOS-LOGIC> do index.html e executa com o runner nativo do Node (node --test).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const src = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const bloco = src.match(/\/\/ <PERIODOS-LOGIC>([\s\S]*?)\/\/ <\/PERIODOS-LOGIC>/);
assert.ok(bloco, 'bloco <PERIODOS-LOGIC> não encontrado no index.html');
const L = new Function(bloco[1] + `;return {
  TURMAS, aulaAplica, alunosElegiveis, dataIsoValida, validarNovoPeriodo, criarPeriodo,
  encerrarPeriodo, validarVinculo, aulaTravada, estatisticasPeriodo, ordenarLinhas
};`)();

// ── fixtures ──
const alunos = [
  { id: 1, nome: 'Ana',   turma: 'Adulto', faixa_cor: 'azul' },
  { id: 2, nome: 'Bruno', turma: 'Adulto', faixa_cor: 'branca' },
  { id: 3, nome: 'Caio',  turma: 'Kids',   faixa_cor: 'cinza' },
  { id: 4, nome: 'Duda',  turma: 'Adulto', faixa_cor: 'roxa' },
];
const periodoAdulto = { id: 10, turma: 'Adulto', data_inicio: '2026-12-01', data_fim: null, status: 'andamento' };
const pres = (aluno_id, aula_id, presente = true) => ({ aluno_id, aula_id, presente });

// ───────── Criação ─────────
test('criação de período: dados válidos geram período em andamento', () => {
  const dados = { turma: 'Adulto', data_inicio: '2026-12-10' };
  assert.deepEqual(L.validarNovoPeriodo([], dados), { ok: true });
  const p = L.criarPeriodo(dados, '2026-12-10');
  assert.equal(p.status, 'andamento');
  assert.equal(p.data_fim, null);
  assert.equal(p.criado_em, '2026-12-10');
});

test('criação: rejeita data inválida e turma inválida', () => {
  for (const d of ['', '2026-13-01', '2026-02-30', '10/12/2026', null, undefined]) {
    assert.equal(L.validarNovoPeriodo([], { turma: 'Adulto', data_inicio: d }).ok, false, `data ${d}`);
  }
  assert.equal(L.validarNovoPeriodo([], { turma: 'Infantil', data_inicio: '2026-12-10' }).ok, false);
  assert.equal(L.dataIsoValida('2028-02-29'), true);   // bissexto
  assert.equal(L.dataIsoValida('2027-02-29'), false);
});

test('criação: períodos simultâneos para turmas diferentes são permitidos', () => {
  const existentes = [periodoAdulto];
  assert.equal(L.validarNovoPeriodo(existentes, { turma: 'Kids', data_inicio: '2026-12-10' }).ok, true);
  assert.equal(L.validarNovoPeriodo(existentes, { turma: 'Mista', data_inicio: '2026-12-10' }).ok, true);
});

// ───────── Duplicados e conflitos ─────────
test('duplicidade: dois períodos em andamento na mesma turma são bloqueados', () => {
  const r = L.validarNovoPeriodo([periodoAdulto], { turma: 'Adulto', data_inicio: '2026-12-20' });
  assert.equal(r.ok, false);
  assert.match(r.erro, /em andamento/);
});

test('conflito: início anterior ao fim de período encerrado da mesma turma é bloqueado', () => {
  const enc = { id: 11, turma: 'Adulto', data_inicio: '2026-06-01', data_fim: '2026-08-31', status: 'encerrado' };
  assert.equal(L.validarNovoPeriodo([enc], { turma: 'Adulto', data_inicio: '2026-08-15' }).ok, false);
  assert.equal(L.validarNovoPeriodo([enc], { turma: 'Adulto', data_inicio: '2026-08-31' }).ok, true); // mesmo dia do fim: ok
  assert.equal(L.validarNovoPeriodo([enc], { turma: 'Adulto', data_inicio: '2026-09-01' }).ok, true);
  // turma diferente não conflita
  assert.equal(L.validarNovoPeriodo([enc], { turma: 'Kids', data_inicio: '2026-08-15' }).ok, true);
});

test('duplicidade: mesma turma e mesma data de início é bloqueada', () => {
  const enc = { id: 12, turma: 'Kids', data_inicio: '2026-03-01', data_fim: '2026-03-01', status: 'encerrado' };
  assert.equal(L.validarNovoPeriodo([enc], { turma: 'Kids', data_inicio: '2026-03-01' }).ok, false);
});

// ───────── Encerramento ─────────
test('encerramento: registra data de fim, muda status e preserva demais campos', () => {
  const r = L.encerrarPeriodo(periodoAdulto, '2026-12-31');
  assert.equal(r.ok, true);
  assert.equal(r.periodo.status, 'encerrado');
  assert.equal(r.periodo.data_fim, '2026-12-31');
  assert.equal(r.periodo.data_inicio, periodoAdulto.data_inicio);
  assert.equal(periodoAdulto.status, 'andamento', 'não muta o original');
});

test('encerramento: não permite encerrar duas vezes; data de fim nunca antes do início', () => {
  const enc = L.encerrarPeriodo(periodoAdulto, '2026-12-31').periodo;
  assert.equal(L.encerrarPeriodo(enc, '2027-01-01').ok, false);
  const futuro = { ...periodoAdulto, data_inicio: '2027-01-10' };
  assert.equal(L.encerrarPeriodo(futuro, '2026-12-10').periodo.data_fim, '2027-01-10');
});

// ───────── Vínculo aula ↔ período ─────────
test('vínculo é opcional: sem período é sempre válido', () => {
  assert.equal(L.validarVinculo(null, { turma: 'Adulto' }).ok, true);
});

test('vínculo: bloqueia período encerrado e turma incompatível', () => {
  const enc = L.encerrarPeriodo(periodoAdulto, '2026-12-31').periodo;
  assert.equal(L.validarVinculo(enc, { turma: 'Adulto' }).ok, false);
  assert.equal(L.validarVinculo(periodoAdulto, { turma: 'Kids' }).ok, false);
  assert.equal(L.validarVinculo(periodoAdulto, { turma: 'Mista' }).ok, false);
  assert.equal(L.validarVinculo(periodoAdulto, { turma: 'Adulto' }).ok, true);
});

test('edição/remoção de vínculo: aula pode trocar ou perder o período enquanto ele está ativo', () => {
  const aula = { id: 1, turma: 'Adulto', periodo_id: 10 };
  assert.equal(L.aulaTravada(aula, [periodoAdulto]), false);
  assert.equal(L.validarVinculo(null, aula).ok, true); // remover vínculo
});

test('travamento: aula de período encerrado fica travada; sem período nunca trava', () => {
  const enc = { ...periodoAdulto, status: 'encerrado', data_fim: '2026-12-31' };
  assert.equal(L.aulaTravada({ id: 1, turma: 'Adulto', periodo_id: 10 }, [enc]), true);
  assert.equal(L.aulaTravada({ id: 2, turma: 'Adulto', periodo_id: null }, [enc]), false);
  assert.equal(L.aulaTravada({ id: 3, turma: 'Adulto' }, [enc]), false); // aula antiga, sem campo
});

// ───────── Contabilização ─────────
const aulas = [
  { id: 1, turma: 'Adulto', periodo_id: 10 },
  { id: 2, turma: 'Adulto', periodo_id: 10 },
  { id: 3, turma: 'Adulto', periodo_id: 10 },
  { id: 4, turma: 'Adulto', periodo_id: null },   // fora do período
  { id: 5, turma: 'Adulto', periodo_id: 99 },     // outro período
];

test('contagem: considera só aulas vinculadas e inclui alunos com zero presenças', () => {
  const presencas = [pres(1, 1), pres(1, 2), pres(1, 3), pres(2, 1), pres(1, 4), pres(2, 5)];
  const st = L.estatisticasPeriodo(periodoAdulto, aulas, alunos, presencas);
  assert.equal(st.totalAulas, 3);
  const por = Object.fromEntries(st.linhas.map(l => [l.aluno.nome, l]));
  assert.equal(por.Ana.presencas, 3);
  assert.equal(por.Bruno.presencas, 1);   // presença na aula 5 (outro período) não conta
  assert.equal(por.Duda.presencas, 0);    // zero presenças aparece
  assert.equal(por.Caio, undefined);      // Kids não pertence a período Adulto
  assert.equal(por.Ana.percentual, 100);
  assert.equal(por.Bruno.percentual, 33);
});

test('contagem: registro duplicado de presença conta uma única vez', () => {
  const presencas = [pres(1, 1), pres(1, 1), pres(1, 1)];
  const st = L.estatisticasPeriodo(periodoAdulto, aulas, alunos, presencas);
  assert.equal(st.linhas.find(l => l.aluno.id === 1).presencas, 1);
});

test('contagem: presente=false não conta e alterações posteriores são refletidas', () => {
  const presencas = [pres(1, 1), pres(1, 2)];
  assert.equal(L.estatisticasPeriodo(periodoAdulto, aulas, alunos, presencas).linhas.find(l => l.aluno.id === 1).presencas, 2);
  presencas[1].presente = false;  // sensei desmarca
  assert.equal(L.estatisticasPeriodo(periodoAdulto, aulas, alunos, presencas).linhas.find(l => l.aluno.id === 1).presencas, 1);
  presencas.push(pres(1, 3));     // marca outra aula
  assert.equal(L.estatisticasPeriodo(periodoAdulto, aulas, alunos, presencas).linhas.find(l => l.aluno.id === 1).presencas, 2);
});

test('baixa frequência: abaixo de 50% sinaliza; período sem aulas não sinaliza ninguém', () => {
  const st = L.estatisticasPeriodo(periodoAdulto, aulas, alunos, [pres(1, 1), pres(1, 2), pres(2, 1)]);
  assert.equal(st.linhas.find(l => l.aluno.id === 1).baixa, false); // 67%
  assert.equal(st.linhas.find(l => l.aluno.id === 2).baixa, true);  // 33%
  const vazio = L.estatisticasPeriodo({ ...periodoAdulto, id: 77 }, aulas, alunos, []);
  assert.equal(vazio.totalAulas, 0);
  assert.ok(vazio.linhas.every(l => !l.baixa && l.percentual === 0));
});

test('período Mista: considera todos os alunos (Adulto e Kids)', () => {
  const pm = { id: 20, turma: 'Mista', data_inicio: '2026-12-01', data_fim: null, status: 'andamento' };
  const aulasM = [{ id: 30, turma: 'Mista', periodo_id: 20 }, { id: 31, turma: 'Mista', periodo_id: 20 }];
  const st = L.estatisticasPeriodo(pm, aulasM, alunos, [pres(3, 30), pres(3, 31), pres(1, 30)]);
  assert.equal(st.linhas.length, 4);
  assert.equal(st.linhas.find(l => l.aluno.id === 3).presencas, 2); // Kids participa
  assert.equal(st.linhas.find(l => l.aluno.id === 1).presencas, 1);
});

test('aula Mista vale para Adulto e Kids', () => {
  assert.equal(L.aulaAplica({ turma: 'Mista' }, 'Adulto'), true);
  assert.equal(L.aulaAplica({ turma: 'Mista' }, 'Kids'), true);
  assert.equal(L.aulaAplica({ turma: 'Adulto' }, 'Kids'), false);
  assert.equal(L.aulaAplica({ turma: 'Kids' }, 'Kids'), true);
});

test('ordenação por nome e por presenças (desempate por nome)', () => {
  const st = L.estatisticasPeriodo(periodoAdulto, aulas, alunos, [pres(2, 1), pres(2, 2), pres(4, 1), pres(4, 2), pres(1, 1)]);
  assert.deepEqual(L.ordenarLinhas(st.linhas, 'nome').map(l => l.aluno.nome), ['Ana', 'Bruno', 'Duda']);
  assert.deepEqual(L.ordenarLinhas(st.linhas, 'presencas').map(l => l.aluno.nome), ['Bruno', 'Duda', 'Ana']);
});

// ───────── Histórico ─────────
test('histórico: resultados de período encerrado seguem consultáveis e idênticos', () => {
  const presencas = [pres(1, 1), pres(1, 2), pres(2, 3)];
  const antes = L.estatisticasPeriodo(periodoAdulto, aulas, alunos, presencas);
  const enc = L.encerrarPeriodo(periodoAdulto, '2026-12-31').periodo;
  const depois = L.estatisticasPeriodo(enc, aulas, alunos, presencas);
  assert.deepEqual(
    depois.linhas.map(l => [l.aluno.id, l.presencas, l.percentual]),
    antes.linhas.map(l => [l.aluno.id, l.presencas, l.percentual])
  );
});
