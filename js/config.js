// Réglages de l'appli. Laisser supabaseUrl vide = mode démo (données d'exemple dans le navigateur).
// Après la création du projet Supabase, coller ici l'URL et la clé "anon public"
// (Supabase > Project Settings > API). Ces deux valeurs sont faites pour être publiques :
// la sécurité vient des règles d'accès de la base, pas de la clé.
window.BUBBLE_CONFIG = {
  supabaseUrl: "https://fnmpnexxwixhugfkrblq.supabase.co",
  supabaseAnonKey: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImZubXBuZXh4d2l4aHVnZmtyYmxxIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTY1NzYwODksImV4cCI6MjExMjE1MjA4OX0.fSJ6hCGaOa4yuh1VE1Hak1IbII2mLWaaKiYhiao0WEs",
  // Doit être identique à LOGIN_DOMAIN dans la fonction admin-users.
  loginDomain: "equipe.bubble-ice.app",
};
