import { Link, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { Area, AreaChart, Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import clsx from "clsx";
import {
  Activity, ArrowRight, Building2, CalendarClock, CheckCircle2, Clock3, Database, FileWarning, Landmark, Mail, Receipt, Server, ShieldCheck, Sparkles, XCircle,
} from "lucide-react";
import { api } from "@/lib/api";
import { compacte, dateCourte, dateFr, dateHeure, montant, nombre, relatif, salutation } from "@/lib/format";
import { useSession } from "@/lib/session";
import type { Operation, Tache } from "@/lib/types";
import { Badge, Bouton, Carte, Kpi, Squelette, StatutBadge, Vide } from "@/components/ui";

interface TDB {
  kpis: { operations_mois: number; echecs_mois: number; effets_montant: number; effets_nb: number; rejets_ok: number; rejets_ko: number; a_valider: number };
  a_valider: Operation[]; en_cours: Operation[]; recentes: Operation[]; prochaines: Tache[];
  tendance: { echeance: string; total: number; nb: number }[]; activite: { jour: string; nb: number; echecs: number }[];
}
const ROUTE: Record<string, string> = { effets: "/effets", rejets: "/rejets", impots: "/impots", facturation: "/facturation", outils: "/outils" };
const ICONE: Record<string, any> = { effets: Landmark, rejets: FileWarning, impots: Building2, facturation: Receipt, outils: Server };

function Infobulle({ active, payload, label, format }: any) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-xl border border-ink-200 bg-white/95 px-3 py-2 text-[12.5px] shadow-xl backdrop-blur dark:border-ink-700 dark:bg-ink-850/95">
      <div className="font-semibold">{format ? format(label) : label}</div>
      {payload.map((p: any) => <div key={p.dataKey} className="tnum text-ink-600 dark:text-ink-300">{p.name} : {p.dataKey === "total" ? montant(p.value) : nombre(p.value)}</div>)}
    </div>
  );
}

function Sante() {
  const { data } = useQuery({ queryKey: ["sante"], queryFn: () => api<any>("/api/sante"), refetchInterval: 60000 });
  const { config } = useSession();
  const point = (ok?: boolean) => <span className={clsx("inline-block h-2 w-2 shrink-0 rounded-full", ok === undefined ? "bg-ink-300" : ok ? "bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,.7)]" : "bg-rose-500")} />;
  return (
    <Carte titre="État des connexions" action={data && <span className="text-[12px] text-ink-400">{data.demo ? "mode démo · non testé" : relatif(data.verifie_le)}</span>}>
      <div className="space-y-3">
        {(config?.environnements || []).map((e) => (
          <div key={e.code}>
            <div className="mb-1.5 text-[12px] font-semibold uppercase tracking-wider text-ink-400">{e.libelle}</div>
            <div className="grid grid-cols-2 gap-2">
              <div className="flex items-center gap-2 rounded-xl bg-ink-50 px-3 py-2 text-[13px] dark:bg-ink-850"><Database className="h-4 w-4 text-ink-400" />Oracle<span className="ml-auto">{point(data?.environnements?.[e.code]?.oracle?.ok)}</span></div>
              <div className="flex items-center gap-2 rounded-xl bg-ink-50 px-3 py-2 text-[13px] dark:bg-ink-850"><Server className="h-4 w-4 text-ink-400" />Serveur batch<span className="ml-auto">{point(data?.environnements?.[e.code]?.batch?.ok)}</span></div>
            </div>
          </div>
        ))}
        <div className="grid grid-cols-2 gap-2 pt-1">
          <div className="flex items-center gap-2 rounded-xl bg-ink-50 px-3 py-2 text-[13px] dark:bg-ink-850"><ShieldCheck className="h-4 w-4 text-ink-400" />Annuaire<span className="ml-auto">{point(data?.annuaire?.ok)}</span></div>
          <div className="flex items-center gap-2 rounded-xl bg-ink-50 px-3 py-2 text-[13px] dark:bg-ink-850"><Mail className="h-4 w-4 text-ink-400" />E-mails<span className="ml-auto">{point(data?.messagerie?.ok)}</span></div>
        </div>
      </div>
    </Carte>
  );
}

export default function TableauDeBord() {
  const { moi, peut, libelleEnv, env } = useSession();
  const nav = useNavigate();
  const { data, isLoading } = useQuery({ queryKey: ["tdb"], queryFn: () => api<TDB>("/api/tableau-de-bord"), refetchInterval: 15000 });
  const prenom = (moi?.nom || moi?.login || "").split(" ")[0];
  const aujourdhui = new Date().toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  const k = data?.kpis;

  return (
    <div className="space-y-6">
      <section className="mesh-bg relative overflow-hidden rounded-3xl px-6 py-7 text-white shadow-lift sm:px-8">
        <div className="grid-lines absolute inset-0" />
        <div className="absolute -right-16 -top-20 h-64 w-64 animate-mesh rounded-full bg-accent-500/20 blur-3xl" />
        <div className="relative flex flex-wrap items-end justify-between gap-6">
          <div>
            <div className="flex items-center gap-2 text-[13px] capitalize text-ink-300"><Sparkles className="h-4 w-4 text-accent-400" />{aujourdhui}</div>
            <h1 className="mt-2 text-[30px] font-semibold tracking-tight">{salutation()} {prenom}</h1>
            <p className="mt-1 text-[14.5px] text-ink-300">
              {k ? (k.a_valider ? <>Vous avez <b className="text-accent-300">{k.a_valider} opération{k.a_valider > 1 ? "s" : ""} à valider</b> sur {libelleEnv()}.</>
                : <>Tout est à jour sur {libelleEnv()}.</>) : "Chargement…"}
            </p>
          </div>
          <div className="flex flex-wrap gap-2.5">
            {peut("effets.executer") && <Bouton variante="accent" icone={<Landmark className="h-4 w-4" />} onClick={() => nav("/effets/nouveau")}>Intégrer des effets</Bouton>}
            {peut("rejets.executer") && <Bouton variante="secondaire" className="!border-white/15 !bg-white/10 !text-white hover:!bg-white/20" icone={<FileWarning className="h-4 w-4" />} onClick={() => nav("/rejets/nouveau")}>Rejets</Bouton>}
            {peut("impots.executer") && <Bouton variante="secondaire" className="!border-white/15 !bg-white/10 !text-white hover:!bg-white/20" icone={<Building2 className="h-4 w-4" />} onClick={() => nav("/impots/nouveau")}>Impôts</Bouton>}
          </div>
        </div>
      </section>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {isLoading || !k ? [0, 1, 2, 3].map((i) => <Squelette key={i} className="h-[124px]" />) : (<>
          <Kpi libelle="Effets intégrés ce mois" valeur={compacte(k.effets_montant)} detail={`${nombre(k.effets_nb)} règlements créés`} icone={<Landmark className="h-5 w-5" />}
            tendance={data!.tendance.length > 1 && (
              <ResponsiveContainer><AreaChart data={data!.tendance}><defs><linearGradient id="kg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#1676b5" stopOpacity={.35} /><stop offset="1" stopColor="#1676b5" stopOpacity={0} /></linearGradient></defs>
                <Area type="monotone" dataKey="total" stroke="#1676b5" strokeWidth={2} fill="url(#kg)" /></AreaChart></ResponsiveContainer>)} />
          <Kpi libelle="Rejets traités ce mois" valeur={nombre(k.rejets_ok)} detail={k.rejets_ko ? <span className="text-amber-600 dark:text-amber-400">{nombre(k.rejets_ko)} ligne(s) KO à traiter</span> : "Aucun KO"} icone={<FileWarning className="h-5 w-5" />} ton="accent" />
          <Kpi libelle="À valider" valeur={nombre(k.a_valider)} detail={k.a_valider ? "En attente d'une décision" : "Rien en attente"} icone={<Clock3 className="h-5 w-5" />} ton={k.a_valider ? "alerte" : "succes"} />
          <Kpi libelle="Opérations ce mois" valeur={nombre(k.operations_mois)} detail={k.echecs_mois ? <span className="text-rose-600 dark:text-rose-400">{k.echecs_mois} en échec</span> : "Aucun échec"} icone={<Activity className="h-5 w-5" />} ton={k.echecs_mois ? "erreur" : "marque"}
            tendance={data && (
              <ResponsiveContainer><BarChart data={data.activite} barCategoryGap={3}><Bar dataKey="nb" fill="#1676b5" radius={[3, 3, 0, 0]} minPointSize={3} opacity={.85} /></BarChart></ResponsiveContainer>)} />
        </>)}
      </div>

      <div className="grid gap-6 xl:grid-cols-3">
        <div className="min-w-0 space-y-6 xl:col-span-2">
          {peut("effets.voir") && (
            <Carte titre="Montants intégrés par échéance" sousTitre={`Effets · ${libelleEnv(env)}`} action={<Link to="/effets" className="inline-flex items-center gap-1 text-[13px] font-semibold text-brand-600 hover:underline">Détail<ArrowRight className="h-3.5 w-3.5" /></Link>}>
              {data?.tendance.length ? (
                <div className="h-[260px]">
                  <ResponsiveContainer>
                    <BarChart data={data.tendance} margin={{ left: 6, right: 6, top: 10 }} maxBarSize={44}>
                      <defs><linearGradient id="g1" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#2a93d6" /><stop offset="1" stopColor="#0f5a8f" /></linearGradient></defs>
                      <XAxis dataKey="echeance" tickFormatter={dateCourte} tick={{ fontSize: 12, fill: "#94a0b2" }} axisLine={false} tickLine={false} />
                      <YAxis tickFormatter={(v) => compacte(v)} tick={{ fontSize: 12, fill: "#94a0b2" }} axisLine={false} tickLine={false} width={56} />
                      <Tooltip content={<Infobulle format={dateFr} />} cursor={{ fill: "rgba(22,118,181,.08)" }} />
                      <Bar dataKey="total" name="Montant intégré" fill="url(#g1)" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              ) : <Vide icone={<Landmark className="h-6 w-6" />} titre="Aucune intégration terminée" texte="Le graphique apparaîtra après la première intégration d'effets." />}
            </Carte>
          )}

          <Carte titre="Dernières opérations" pad={false} action={<span className="text-[12.5px] text-ink-400">{libelleEnv()}</span>}>
            {!data?.recentes.length ? <Vide titre="Aucune opération" texte="Les opérations de tous les modules apparaîtront ici." /> : (
              <ul className="divide-y divide-ink-100 dark:divide-ink-800">
                {data.recentes.map((o, i) => {
                  const I = ICONE[o.module] || Activity;
                  return (
                    <motion.li key={o.id} initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: i * .03 }}>
                      <Link to={`${ROUTE[o.module] || ""}/${o.id}`} className="flex items-center gap-4 px-5 py-3.5 transition hover:bg-ink-50 dark:hover:bg-ink-850 sm:px-6">
                        <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-600 dark:bg-brand-500/10 dark:text-brand-300"><I className="h-[18px] w-[18px]" /></div>
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-[14px] font-semibold">{o.titre}</div>
                          <div className="truncate text-[12.5px] text-ink-500">{o.cree_par_nom || o.cree_par} · {relatif(o.cree_le)}{o.resume?.message ? ` · ${o.resume.message}` : ""}</div>
                        </div>
                        <StatutBadge statut={o.statut} />
                      </Link>
                    </motion.li>
                  );
                })}
              </ul>
            )}
          </Carte>
        </div>

        <div className="space-y-6">
          <Carte titre="À valider" action={data?.a_valider.length ? <Badge ton="alerte">{data.a_valider.length}</Badge> : undefined} pad={false}>
            {!data?.a_valider.length ? (
              <div className="flex items-center gap-3 px-6 py-6 text-[13.5px] text-ink-500"><CheckCircle2 className="h-5 w-5 text-emerald-500" />Aucune opération en attente.</div>
            ) : (
              <ul className="divide-y divide-ink-100 dark:divide-ink-800">
                {data.a_valider.map((o) => (
                  <li key={o.id}><Link to={`${ROUTE[o.module]}/${o.id}`} className="block px-5 py-3.5 transition hover:bg-amber-50/50 dark:hover:bg-amber-500/5 sm:px-6">
                    <div className="flex items-center justify-between gap-2"><span className="truncate text-[13.5px] font-semibold">{o.titre}</span><ArrowRight className="h-4 w-4 shrink-0 text-ink-400" /></div>
                    <div className="mt-0.5 truncate text-[12.5px] text-ink-500">{o.resume?.message || `Préparée ${relatif(o.cree_le)}`}</div>
                  </Link></li>
                ))}
              </ul>
            )}
          </Carte>

          {peut("taches.voir") && (
            <Carte titre="Prochaines tâches planifiées" pad={false} action={<Link to="/supervision" className="text-[13px] font-semibold text-brand-600 hover:underline">Gérer</Link>}>
              {!data?.prochaines.length ? <div className="px-6 py-6 text-[13.5px] text-ink-500">Aucune tâche active sur {libelleEnv()}.</div> : (
                <ul className="divide-y divide-ink-100 dark:divide-ink-800">
                  {data.prochaines.map((t) => (
                    <li key={t.code} className="flex items-center gap-3 px-5 py-3.5 sm:px-6">
                      <div className="grid h-9 w-9 place-items-center rounded-xl bg-accent-500/15 text-accent-600"><CalendarClock className="h-[18px] w-[18px]" /></div>
                      <div className="min-w-0"><div className="truncate text-[13.5px] font-semibold">{t.libelle}</div><div className="text-[12.5px] text-ink-500">{dateHeure(t.prochaine)} · {relatif(t.prochaine)}</div></div>
                    </li>
                  ))}
                </ul>
              )}
            </Carte>
          )}

          <Sante />

          {data?.en_cours.length ? (
            <Carte titre="En cours">
              {data.en_cours.map((o) => (
                <Link key={o.id} to={`${ROUTE[o.module]}/${o.id}`} className="flex items-center gap-3 py-1.5 text-[13.5px] hover:text-brand-600">
                  <span className="relative flex h-2.5 w-2.5"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-brand-400 opacity-75" /><span className="relative h-2.5 w-2.5 rounded-full bg-brand-500" /></span>{o.titre}
                </Link>
              ))}
            </Carte>
          ) : null}
          {data && data.kpis.echecs_mois > 0 && (
            <div className="flex items-center gap-2 text-[12.5px] text-rose-600"><XCircle className="h-4 w-4" />{data.kpis.echecs_mois} opération(s) en échec ce mois-ci : consultez la supervision.</div>
          )}
        </div>
      </div>
    </div>
  );
}
