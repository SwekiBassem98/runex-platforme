import { readFileSync } from 'node:fs';

const ENVIRONNEMENT = 'production-purge';

try {
  const mode = process.argv[2];
  const valeur = JSON.parse(readFileSync(0, 'utf8'));
  const proprietaire = Number(process.env.REPO_OWNER_ID);
  if (!Number.isSafeInteger(proprietaire) || proprietaire < 1) {
    throw new Error('Le propriétaire du dépôt ne peut pas être confirmé.');
  }

  if (mode === 'regles') {
    const approbateurRequis = valeur?.protection_rules?.some((regle) =>
      regle.type === 'required_reviewers' && regle.reviewers?.some(({ type, reviewer }) =>
        type === 'User' && reviewer?.id === proprietaire));
    if (valeur?.name !== ENVIRONNEMENT || !Number.isSafeInteger(valeur.id) || valeur.id < 1 || !approbateurRequis) {
      throw new Error('Dans Settings → Environments → production-purge, ajoutez le propriétaire aux approbateurs requis.');
    }
    console.log(valeur.id);
  } else if (mode === 'approbation') {
    const environmentId = Number(process.env.ENVIRONMENT_ID);
    const approuve = Number.isSafeInteger(environmentId) && environmentId > 0 && Array.isArray(valeur) &&
      valeur.some(({ state, user, environments }) => state === 'approved' && user?.id === proprietaire &&
        environments?.some(({ id, name }) => id === environmentId && name === ENVIRONNEMENT));
    if (!approuve) {
      throw new Error('Aucune approbation du propriétaire pour production-purge sur cette exécution.');
    }
  } else {
    throw new Error('Contrôle d’approbation inconnu.');
  }
} catch (err) {
  // Ne pas afficher le contenu de la réponse GitHub, notamment les commentaires.
  const message = err instanceof SyntaxError || err instanceof TypeError
    ? 'Réponse GitHub invalide : approbation non confirmée.'
    : err.message;
  console.error(`::error::${message}`);
  process.exitCode = 1;
}
