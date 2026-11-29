import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { type EstadoPeca, filaDoPosto } from '../calculo'
import { postosDaCelula, situacaoDosPostos, useCelulaEscolhida, type PostoVirtual } from '../chao'
import { EscolhaCelula } from '../componentes/EscolhaCelula'
import { dataBR, hora, Modal, Selo, useAviso, Vazio } from '../componentes/ui'
import { useDados } from '../dados'
import { useAcesso } from '../sessao'
import { erroTexto, sb } from '../supabase'

export default function Apontar() {
  const d = useDados()
  const a = useAcesso()
  const { celulaId, setCelulaId, minhas, todas } = useCelulaEscolhida(d, a)
  const [params, setParams] = useSearchParams()
  const postoId = params.get('posto')
  const { aviso, avisar } = useAviso()

  if (!celulaId) return <Vazio>Nenhuma célula cadastrada.</Vazio>
  const postos = postosDaCelula(d, celulaId)
  const posto = postos.find((p) => p.id === postoId) ?? null

  return (
    <div className="space-y-4">
      {!posto ? (
        <>
          <EscolhaCelula celulaId={celulaId} minhas={minhas} todas={todas} aoEscolher={(id) => { setCelulaId(id); setParams({}) }} />
          <h1 className="text-xl font-semibold text-marinho">Qual posto?</h1>
          <ListaPostos celulaId={celulaId} aoEscolher={(id) => setParams({ posto: id })} />
        </>
      ) : (
        <PecaDoPosto
          key={posto.id}
          celulaId={celulaId}
          posto={posto}
          voltar={() => setParams({})}
          avisar={avisar}
          podeEscrever={a.podeEscrever}
          contraMestre={a.colaborador_nome ?? a.nome}
        />
      )}
      {aviso}
    </div>
  )
}

function ListaPostos({ celulaId, aoEscolher }: { celulaId: string; aoEscolher: (id: string) => void }) {
  const d = useDados()
  const info = situacaoDosPostos(d, celulaId, d.turnoAtual.data, d.turnoAtual.turno)
  if (!info.length) return <Vazio>Esta célula não tem etapas no tempo padrão.</Vazio>
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      {info.map(({ posto, status }) => {
        const fila = filaDoPosto(d.estados, celulaId, posto.etapa, posto.real)
        const prox = fila[0]
        return (
          <button key={posto.id} onClick={() => aoEscolher(posto.id)}
            className="cartao flex min-h-16 items-center justify-between gap-3 px-4 py-3 text-left hover:border-slate-300 active:bg-slate-50">
            <span className="min-w-0">
              <span className="block truncate font-semibold text-slate-800">{posto.nome}</span>
              <span className="block truncate text-sm text-slate-500">
                {prox ? `Próxima: ${prox.peca.modelo} · ${prox.peca.serie}` : 'Nada na fila'}
              </span>
            </span>
            <span className="flex shrink-0 flex-col items-end gap-1">
              {status !== 'produzindo' && (
                <Selo classe={status === 'parado' ? 'bg-vermelho/10 text-vermelho border-vermelho/30' : 'bg-ambar/12 text-ambar border-ambar/30'}>
                  {status === 'parado' ? 'Parado' : 'Sem operador'}
                </Selo>
              )}
              <span className="text-sm tabular-nums text-slate-500">{fila.length} na fila</span>
            </span>
          </button>
        )
      })}
    </div>
  )
}

function PecaDoPosto({ celulaId, posto, voltar, avisar, podeEscrever, contraMestre }: {
  celulaId: string
  posto: PostoVirtual
  voltar: () => void
  avisar: ReturnType<typeof useAviso>['avisar']
  podeEscrever: boolean
  contraMestre: string | null
}) {
  const d = useDados()
  const fila = useMemo(() => filaDoPosto(d.estados, celulaId, posto.etapa, posto.real), [d.estados, celulaId, posto])
  const [escolhida, setEscolhida] = useState<string | null>(null)
  const [verFila, setVerFila] = useState(false)
  const [salvando, setSalvando] = useState(false)
  const [retrabalho, setRetrabalho] = useState(false)
  const atual: EstadoPeca | undefined = fila.find((e) => e.peca.chave === escolhida) ?? fila[0]
  const cel = d.mapaCelulas.get(celulaId)

  async function apontar(tipo: 'concluida' | 'retrabalho', obs?: string) {
    if (!atual?.proxima) return
    setSalvando(true)
    const { data, error } = await sb.from('cal_apontamentos').insert({
      serie: atual.peca.serie, celula_id: celulaId, peca: atual.peca.peca, etapa: atual.proxima.etapa,
      posto_id: posto.real?.id ?? null, tipo, contra_mestre: contraMestre, obs: obs || null,
    }).select('id').single()
    setSalvando(false)
    if (error) return avisar({ texto: erroTexto(error), tom: 'erro' })
    const ultima = atual.peca.etapas[atual.peca.etapas.length - 1].etapa === atual.proxima.etapa
    setEscolhida(null)
    await d.recarregar(['apontamentos'])
    avisar({
      tom: 'ok',
      texto: tipo === 'retrabalho'
        ? `Retrabalho registrado · ${atual.peca.serie}`
        : ultima ? `${atual.peca.peca} ${atual.peca.serie} entregue` : `${atual.proxima.operacao} concluída · ${atual.peca.serie}`,
      acao: {
        rotulo: 'Desfazer',
        fazer: async () => {
          const { error: e } = await sb.from('cal_apontamentos').delete().eq('id', data.id)
          if (e) avisar({ texto: erroTexto(e), tom: 'erro' })
          await d.recarregar(['apontamentos'])
        },
      },
    })
  }

  return (
    <div className="space-y-4">
      <button className="text-sm font-medium text-azul" onClick={voltar}>← {cel?.nome} · trocar posto</button>
      <div>
        <h1 className="text-2xl font-semibold text-marinho">{posto.nome}</h1>
        <p className="text-sm text-slate-500">Etapa {posto.etapa}{posto.real && (posto.real.so_faz.length || posto.real.nao_faz.length) ? ` · ${[
          posto.real.so_faz.length ? `só faz ${posto.real.so_faz.join(', ')}` : '',
          posto.real.nao_faz.length ? `não faz ${posto.real.nao_faz.join(', ')}` : ''].filter(Boolean).join(' · ')}` : ''}</p>
      </div>

      {!atual ? (
        <Vazio>Nenhuma peça esperando esta etapa. As peças entram aqui quando a etapa anterior é concluída.</Vazio>
      ) : (
        <section className="cartao p-4" aria-label="Próxima peça">
          <div className="text-sm text-slate-500">{escolhida ? 'Peça escolhida' : 'Próxima peça da tripa'}</div>
          <div className="mt-1 text-3xl font-semibold tracking-tight text-marinho">{atual.peca.modelo}</div>
          <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-[15px]">
            <div><dt className="text-xs text-slate-500">Série</dt><dd className="font-semibold">{atual.peca.serie}</dd></div>
            <div><dt className="text-xs text-slate-500">Peça</dt><dd className="font-semibold">{atual.peca.peca}</dd></div>
            <div>
              <dt className="text-xs text-slate-500">Etapa</dt>
              <dd className="font-semibold">{atual.proxima!.etapa} de {atual.peca.etapas.length} · {atual.proxima!.operacao}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Line-on</dt>
              <dd className={`font-semibold ${atual.situacao === 'atrasada' ? 'text-vermelho' : ''}`}>{dataBR(atual.peca.lineOn)}{atual.situacao === 'atrasada' && ' · atrasada'}</dd>
            </div>
            <div className="col-span-2">
              <dt className="text-xs text-slate-500">Término previsto</dt>
              <dd className="font-semibold">
                {atual.proxima!.minutos
                  ? `${hora(new Date(d.agora.getTime() + atual.proxima!.minutos * 60000))} (${Math.round(atual.proxima!.minutos)} min de tempo padrão)`
                  : 'sem tempo padrão'}
              </dd>
            </div>
          </dl>

          {podeEscrever ? (
            <div className="mt-4 grid gap-2">
              <button className="btn-ok min-h-16 text-lg" disabled={salvando} onClick={() => apontar('concluida')}>
                {salvando ? 'Salvando…' : 'Peça concluída agora'}
              </button>
              <div className="grid grid-cols-2 gap-2">
                <button className="btn-sec" disabled={salvando} onClick={() => setRetrabalho(true)}>Retrabalho/refugo</button>
                <Link className="btn-alerta" to={`/paradas?posto=${encodeURIComponent(posto.id)}`}>Registrar parada</Link>
              </div>
            </div>
          ) : (
            <p className="mt-4 text-sm text-slate-500">Seu perfil é só de consulta.</p>
          )}
        </section>
      )}

      {fila.length > 1 && (
        <section>
          <button className="text-sm font-medium text-azul" onClick={() => setVerFila((v) => !v)}>
            {verFila ? 'Esconder fila' : `Outra peça (${fila.length} na fila)`}
          </button>
          {verFila && (
            <div className="mt-2 cartao divide-y divide-slate-100">
              {fila.slice(0, 15).map((e) => (
                <button key={e.peca.chave} onClick={() => { setEscolhida(e.peca.chave); setVerFila(false) }}
                  className={`flex min-h-12 w-full items-center justify-between gap-3 px-4 py-2 text-left ${e === atual ? 'bg-slate-50' : ''}`}>
                  <span><span className="font-medium">{e.peca.serie}</span> <span className="text-slate-500">· {e.peca.modelo}</span></span>
                  <span className={`text-sm tabular-nums ${e.situacao === 'atrasada' ? 'text-vermelho' : 'text-slate-500'}`}>{dataBR(e.peca.lineOn)}</span>
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      {retrabalho && atual && (
        <ModalRetrabalho aoFechar={() => setRetrabalho(false)} aoConfirmar={(obs) => { setRetrabalho(false); apontar('retrabalho', obs) }} serie={atual.peca.serie} />
      )}
    </div>
  )
}

function ModalRetrabalho({ serie, aoFechar, aoConfirmar }: { serie: string; aoFechar: () => void; aoConfirmar: (obs: string) => void }) {
  const [tipo, setTipo] = useState<'Retrabalho' | 'Refugo'>('Retrabalho')
  const [obs, setObs] = useState('')
  return (
    <Modal titulo={`Retrabalho/refugo · ${serie}`} aoFechar={aoFechar}>
      <div className="grid grid-cols-2 gap-2">
        {(['Retrabalho', 'Refugo'] as const).map((t) => (
          <button key={t} className={t === tipo ? 'chip-on justify-center' : 'chip-off justify-center'} onClick={() => setTipo(t)}>{t}</button>
        ))}
      </div>
      <label className="rotulo mt-4" htmlFor="obs-rt">O que aconteceu? (opcional)</label>
      <input id="obs-rt" className="campo" value={obs} onChange={(e) => setObs(e.target.value)} maxLength={300} />
      <button className="btn-pri mt-4 w-full" onClick={() => aoConfirmar(`${tipo}${obs ? `: ${obs}` : ''}`)}>Registrar</button>
      <p className="mt-2 text-xs text-slate-500">Não conta como etapa concluída nem soma horas-padrão.</p>
    </Modal>
  )
}
