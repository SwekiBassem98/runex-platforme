'use client';

/**
 * Ce que le livreur a noté sur un colis, montré à l'expéditeur (07/12).
 *
 * Les notes du livreur (motif d'un report, d'un refus, d'un retour, remarque à
 * la livraison) n'étaient lisibles que par l'exploitation : l'expéditeur
 * voyait « Reporté » sans savoir pourquoi. Deux affichages :
 *  - `NoteLivreurLigne` : une ligne dans les listes de colis ;
 *  - `CarteMessageLivreur` : l'encadré en tête de la fiche du colis.
 *
 * Les mentions du partenaire de livraison ne sont jamais montrées.
 */

import React from 'react';
import { CalendarClock, MessageSquareText } from 'lucide-react';
import type { PackageDto } from '@logixpress/types';
import { useI18n, type Cle } from '@/i18n';
import { useVocabulaire } from '@/features/expediteur/lib/libelles';

/** Titre des remarques de livreur reçues hors tournée Runex (voir l'API). */
export const TITRE_NOTE = 'Note du livreur';

const PARTENAIRE = /\bJAX\b|partenaire de livraison/i;

export type Tentative = NonNullable<PackageDto['deliveryAttempts']>[number];

const RESULTATS = ['REUSSIE', 'LIVRAISON_PARTIELLE', 'REPORTEE', 'REFUSEE', 'INJOIGNABLE', 'ADRESSE_INCORRECTE', 'PAS_D_ARGENT'];

/** Libellé du résultat d'un passage (« Reporté », « Client injoignable »…). */
export function useResultatTentative() {
  const { t } = useI18n();
  return (statut?: string | null): string => {
    const s = String(statut ?? '');
    if (s === 'LIVRE') return t('tentative.resultat.REUSSIE');
    if (s === 'REPORTE') return t('tentative.resultat.REPORTEE');
    return RESULTATS.includes(s) ? t(`tentative.resultat.${s}` as Cle) : t('tentative.passageEffectue');
  };
}

/** Couleur du résultat : vert livré, ambre reporté, rouge échec. */
export function tonTentative(statut?: string | null): 'ok' | 'report' | 'echec' {
  const s = String(statut ?? '');
  if (s === 'REUSSIE' || s === 'LIVRE' || s === 'LIVRAISON_PARTIELLE') return 'ok';
  if (s === 'REPORTEE' || s === 'REPORTE') return 'report';
  return 'echec';
}

export const noteVisible = (note?: string | null): string | null => {
  const n = note?.trim();
  return n && !PARTENAIRE.test(n) ? n : null;
};

/** Une ligne « Livreur : … » sous un colis, dans une liste. */
export function NoteLivreurLigne({ note }: { note?: string | null }) {
  const { t } = useI18n();
  const n = noteVisible(note);
  if (!n) return null;
  return (
    <span
      className="mt-1 flex items-start gap-1 text-[11px] leading-snug text-amber-900 bg-amber-50 border border-amber-200 rounded px-1.5 py-0.5 max-w-[320px] text-start"
      data-testid="note-livreur-ligne"
      title={n}
    >
      <MessageSquareText className="w-3 h-3 mt-0.5 shrink-0" aria-hidden="true" />
      <span className="line-clamp-2">
        <span className="font-semibold">{t('livreur.note.ligne')}</span> {n}
      </span>
    </span>
  );
}

/** L'encadré « Message du livreur » de la fiche : le dernier passage, en clair. */
export function CarteMessageLivreur({ colis }: { colis: PackageDto }) {
  const { t, formatDateTime, formatDate } = useI18n();
  const resultat = useResultatTentative();
  const voc = useVocabulaire();
  const tentative: Tentative | undefined = (colis.deliveryAttempts ?? [])[0];
  // Remarque reçue sans passage d'un livreur Runex (colis livré par un
  // partenaire) : entrée « Note du livreur » de la chronologie. La plus
  // récente des deux l'emporte.
  const remarque = (colis.trackingTimeline ?? [])
    .filter((e) => e.label === TITRE_NOTE && noteVisible(e.notes))
    .sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp))[0];
  const remarqueRecente = !!remarque && (!tentative?.timestamp || Date.parse(remarque.timestamp) > Date.parse(tentative.timestamp));
  const derniere = remarqueRecente ? undefined : tentative;
  const note = remarqueRecente ? noteVisible(remarque!.notes) : (noteVisible(derniere?.notes) ?? noteVisible(colis.driverNote));
  const pourClient = noteVisible(derniere?.customerNote);
  if (!note && !pourClient) return null;
  const ton = tonTentative(derniere?.status ?? colis.status);
  const statutLibelle = voc.statutColis(colis.status).label;
  const couleurs =
    ton === 'ok'
      ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
      : ton === 'report'
        ? 'bg-amber-50 border-amber-300 text-amber-950'
        : 'bg-rose-50 border-rose-200 text-rose-950';

  return (
    <section className={`rounded-lg border p-4 ${couleurs}`} aria-labelledby="message-livreur" data-testid="message-livreur">
      <div className="flex items-start gap-3">
        <MessageSquareText className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h2 id="message-livreur" className="text-sm font-bold">
              {t('livreur.note.titre')}
            </h2>
            {remarqueRecente && (
              <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-white/70 border border-current/20" data-testid="message-livreur-resultat">
                {statutLibelle}
              </span>
            )}
            {derniere && (
              <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-white/70 border border-current/20" data-testid="message-livreur-resultat">
                {resultat(derniere.status)}
              </span>
            )}
          </div>
          {note && (
            <p className="text-sm leading-relaxed whitespace-pre-line" data-testid="message-livreur-note">
              {note}
            </p>
          )}
          {pourClient && (
            <p className="text-xs">
              <span className="font-semibold">{t('livreur.note.pourClient')}</span> {pourClient}
            </p>
          )}
          {derniere?.rescheduledFor && (
            <p className="text-xs flex items-center gap-1">
              <CalendarClock className="w-3.5 h-3.5" aria-hidden="true" />
              {t('livreur.note.nouveauPassage', { date: formatDate(derniere.rescheduledFor) })}
            </p>
          )}
          {remarqueRecente && (
            <p className="text-[11px] opacity-75">
              <span dir="ltr">{formatDateTime(remarque!.timestamp)}</span>
            </p>
          )}
          {derniere && (
            <p className="text-[11px] opacity-75">
              <span dir="ltr">{formatDateTime(derniere.timestamp ?? null)}</span>
              {derniere.driverName ? ` · ${derniere.driverName}` : ''}
              {(colis.deliveryAttempts?.length ?? 0) > 1 ? ` · ${t('livreur.note.passages', { n: colis.deliveryAttempts?.length ?? 0 })}` : ''}
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
