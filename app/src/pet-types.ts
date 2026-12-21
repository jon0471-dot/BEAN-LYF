export type PetProfile = {
  id: string;
  name: string;
  personality: string;
  appearance: string;
  accent: string;
  isActive: boolean;
  archived: boolean;
  hidden: boolean;
  revision: number;
  config: Record<string, string>;
  image: string | null;
};
