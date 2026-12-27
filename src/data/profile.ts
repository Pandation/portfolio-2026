// ---------------------------------------------------------------------------
// Point d'édition unique pour tout le contenu "réel" du portfolio.
// Remplacez les valeurs ci-dessous par vos propres informations.
// Les libellés d'interface (nav, boutons, titres de section) sont dans
// messages/fr.json et messages/en.json.
// ---------------------------------------------------------------------------

export type Locale = "fr" | "en";

export const siteConfig: {
  name: string;
  initials: string;
  email: string;
  github: string;
  linkedin?: string;
  cvUrl: string;
  // Photo imprimée sur le t-shirt du panda (fichier dans public/), ex. "/tshirt.jpg".
  shirtPhoto?: string;
} = {
  name: "Florian Baumes",
  initials: "FB",
  email: "florianbaumes@gmail.com",
  github: "https://github.com/Pandation",
  cvUrl: "/CV_Florian_Baumes.pdf",
};

// Développeur depuis octobre 2021.
export const yearsOfExperience = "5";

export type Highlight = {
  icon: "refresh" | "bot";
  key: "highlightMaintenance" | "highlightAgentic";
};

export const highlights: Highlight[] = [
  { icon: "refresh", key: "highlightMaintenance" },
  { icon: "bot", key: "highlightAgentic" },
];

export type ExperienceEntry = {
  role: string;
  company: string;
  period: string;
  location: string;
  bullets: string[];
};

export const experience: Record<Locale, ExperienceEntry[]> = {
  fr: [
    {
      role: "Développeur Full-Stack",
      company: "Freelance",
      period: "Nov. 2022 — Présent",
      location: "Montpellier / remote",
      bullets: [
        "Évolutions de SaaS et d'ERP en Next.js / NestJS.",
        "Notifications push, job polling, web workers et optimisation de requêtes SQL.",
        "Refontes UI/UX et force de proposition sur les produits.",
      ],
    },
    {
      role: "Développeur Full-Stack",
      company: "Hospitalidee",
      period: "Mars 2024 — Juil. 2025",
      location: "Full remote",
      bullets: [
        "En charge de l'architecture des études menées par les patients (Next.js, NestJS, MongoDB).",
        "De l'affichage des questionnaires à la gestion des résultats, visibles par les différents acteurs sur leurs dashboards.",
        "Une base de code pensée pour rester maintenable et scalable.",
      ],
    },
    {
      role: "Formateur",
      company: "My Digital School",
      period: "Janv. 2023 — Mars 2023",
      location: "Montpellier",
      bullets: ["Intervention en freelance sur le campus de Montpellier, module de programmation orientée objet."],
    },
    {
      role: "Développeur Full-Stack",
      company: "Datasolution",
      period: "Oct. 2021 — Juil. 2022",
      location: "Full remote",
      bullets: [
        "Évolutions de l'application interne de gestion de l'entreprise (React / Symfony).",
        "Création d'une app mobile first de réservation des places au bureau et de gestion du télétravail.",
      ],
    },
  ],
  en: [
    {
      role: "Full-Stack Developer",
      company: "Freelance",
      period: "Nov. 2022 — Present",
      location: "Montpellier / remote",
      bullets: [
        "Evolving SaaS products and ERPs with Next.js / NestJS.",
        "Push notifications, job polling, web workers and SQL query optimization.",
        "UI/UX redesigns and product suggestions.",
      ],
    },
    {
      role: "Full-Stack Developer",
      company: "Hospitalidee",
      period: "Mar. 2024 — Jul. 2025",
      location: "Full remote",
      bullets: [
        "Owned the architecture of patient-led studies (Next.js, NestJS, MongoDB).",
        "From rendering questionnaires to managing results, shown to each stakeholder on their own dashboards.",
        "A codebase designed to stay maintainable and scalable.",
      ],
    },
    {
      role: "Trainer",
      company: "My Digital School",
      period: "Jan. 2023 — Mar. 2023",
      location: "Montpellier",
      bullets: ["Freelance teaching at the Montpellier campus: object-oriented programming module."],
    },
    {
      role: "Full-Stack Developer",
      company: "Datasolution",
      period: "Oct. 2021 — Jul. 2022",
      location: "Full remote",
      bullets: [
        "Evolved the company's internal management application (React / Symfony).",
        "Built a mobile-first app for booking office desks and managing remote work.",
      ],
    },
  ],
};

export type EducationEntry = {
  degree: string;
  school: string;
  period: string;
};

export const education: Record<Locale, EducationEntry[]> = {
  fr: [
    {
      degree: "Titre RNCP Développeur Web et Web Mobile",
      school: "Centre de Formation de l'Adrar, Montpellier",
      period: "2021",
    },
    {
      degree: "Licence de Mathématiques (première année validée)",
      school: "Faculté des Sciences, Montpellier",
      period: "2018",
    },
    {
      degree: "DAEU B",
      school: "Faculté des Sciences, Montpellier",
      period: "2017",
    },
  ],
  en: [
    {
      degree: "Web and Mobile Web Developer (French RNCP certification)",
      school: "Adrar Training Center, Montpellier",
      period: "2021",
    },
    {
      degree: "Bachelor's in Mathematics (first year completed)",
      school: "Faculty of Sciences, Montpellier",
      period: "2018",
    },
    {
      degree: "DAEU B (university entrance diploma, sciences)",
      school: "Faculty of Sciences, Montpellier",
      period: "2017",
    },
  ],
};

export type Project = {
  title: string;
  description: string;
  stack: string[];
  githubUrl?: string;
  demoUrl?: string;
  featured?: boolean;
  // Visuel affiché sur le panneau publicitaire de l'accueil 3D (fichiers dans
  // public/projects/). Sans média, un visuel est généré à partir du projet.
  // Format conseillé : 16:9 (ex. 1600×900), vidéo mp4 muette en boucle.
  media?: { image?: string; video?: string };
};

// TODO : compléter les stacks techniques et ajouter les liens (démo, code).
export const projects: Record<Locale, Project[]> = {
  fr: [
    {
      title: "Légiflux",
      description:
        "Société cofondée : un SaaS qui connecte les acteurs d'une démarche, en toute transparence.",
      stack: ["SaaS", "Cofondation"],
      featured: true,
    },
    {
      title: "Interface Jarvis",
      description:
        "Mon interface du quotidien : veille, apprentissage et trois agents autonomes qui planifient, codent et relisent les tickets, suivis sur un seul écran.",
      stack: ["Workflows agentiques", "Multi-agents", "Claude Code"],
      featured: true,
    },
    {
      title: "Long Islands Adventure",
      description: "Jeu web mobile, en cours de création et d'écriture.",
      stack: ["Jeu web", "Mobile"],
    },
  ],
  en: [
    {
      title: "Légiflux",
      description: "Co-founded company: a SaaS that connects every stakeholder in a process, transparently.",
      stack: ["SaaS", "Co-founder"],
      featured: true,
    },
    {
      title: "Jarvis Interface",
      description:
        "My daily interface: tech watch, learning and three autonomous agents that plan, code and review tickets, all monitored from one screen.",
      stack: ["Agentic workflows", "Multi-agent", "Claude Code"],
      featured: true,
    },
    {
      title: "Long Islands Adventure",
      description: "Mobile web game, currently being designed and written.",
      stack: ["Web game", "Mobile"],
    },
  ],
};

const tools = {
  fr: ["Claude Code", "Cursor", "Workflows agentiques", "Architecture hexagonale", "Tests unitaires & d'intégration", "Monitoring & performance"],
  en: ["Claude Code", "Cursor", "Agentic workflows", "Hexagonal architecture", "Unit & integration testing", "Monitoring & performance"],
};

const sharedSkills = {
  languages: ["TypeScript", "JavaScript", "C#", "SQL"],
  frontend: ["React", "Next.js", "Angular"],
  backend: ["NestJS", "ASP.NET", "Symfony", "PostgreSQL", "MySQL", "MongoDB"],
};

export const skills: Record<Locale, Record<"languages" | "frontend" | "backend" | "tools", string[]>> = {
  fr: { ...sharedSkills, tools: tools.fr },
  en: { ...sharedSkills, tools: tools.en },
};
