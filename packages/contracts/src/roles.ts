export const ROLES = ['founder', 'head', 'employee', 'intern', 'hr', 'it_admin', 'freelancer', 'client'] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABELS: Record<Role, string> = {
  founder: 'Founder',
  head: 'Department head',
  employee: 'Employee',
  intern: 'Intern',
  hr: 'HR',
  it_admin: 'IT / security admin',
  freelancer: 'Freelancer',
  client: 'Client',
};

export const RESPONSIBILITIES = [
  'servicing', 'strategy', 'content', 'briefing', 'captions', 'design', 'video', 'boost',
] as const;
export type Responsibility = (typeof RESPONSIBILITIES)[number];

export const RESPONSIBILITY_LABELS: Record<Responsibility, string> = {
  servicing: 'Account manager',
  strategy: 'Brand strategy',
  content: 'Content',
  briefing: 'Briefing',
  captions: 'Captions',
  design: 'Design',
  video: 'Video',
  boost: 'Boost, reporting & email',
};
