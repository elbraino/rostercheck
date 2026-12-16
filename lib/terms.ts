/** Access conditions every user must accept (again whenever TERMS_VERSION changes). */
export const TERMS_VERSION = "2026-12-16";

export const TERMS_TITLE = "Avant d'accéder au carnet";

export const TERMS: { h: string; p: string }[] = [
  { h: "Confidentialité", p: "Les contacts de ce carnet sont confidentiels et réservés à votre activité professionnelle au sein de l'équipe. Il est interdit de les copier, exporter, transmettre, publier ou revendre, y compris par capture d'écran." },
  { h: "Accès strictement personnel", p: "Votre lien et votre accès sont nominatifs. Ne les partagez avec personne. Le nombre d'appareils autorisés est limité ; tout nouvel appareil peut être soumis à validation." },
  { h: "Usage professionnel et respectueux", p: "Contactez les personnes uniquement dans un cadre professionnel lié au football. Pas de démarchage de masse, pas de messages non sollicités répétés ; respectez tout refus d'être recontacté." },
  { h: "Données personnelles", p: "Ces numéros et adresses sont des données personnelles (RGPD, loi marocaine 09-08). Vous vous engagez à ne les utiliser que pour cette finalité, à ne pas les conserver hors du carnet et à signaler tout numéro erroné." },
  { h: "Traçabilité", p: "Pour protéger le carnet, vos visites, recherches, numéros affichés et clics (appel, WhatsApp, e-mail) sont enregistrés avec la date, le type d'appareil et une adresse IP tronquée. Les pages affichent votre nom en filigrane." },
  { h: "Manquement", p: "Tout manquement à ces conditions entraîne la suppression immédiate et sans préavis de votre accès, sans préjudice de toute autre action." },
];
