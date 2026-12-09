# Copilote autonome : boîte aux lettres

Cette branche ne sert qu'à recevoir les signaux du Copilote autonome.
Le workflow `.github/workflows/copilote.yml` (sur main) relève toutes les 15 minutes le compteur
public `copilote_etat` de Supabase et laisse un commentaire sur la pull request de cette branche
quand une nouvelle demande arrive. Ce commentaire réveille Claude, qui traite la demande.

**Ne pas fusionner cette pull request.**
