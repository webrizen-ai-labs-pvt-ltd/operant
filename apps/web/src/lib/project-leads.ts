import { useQuery } from "@tanstack/react-query";
import { api } from "./api.ts";

/** Someone on the organization's list of project leads (Settings → Roles & access). */
export interface ProjectLead {
  employeeId: string;
  name: string;
  jobTitle: string | null;
  /** 1 for first place, and so on. */
  place: number;
  /** False once they've left; they stay listed until removed, but are never picked. */
  available: boolean;
  openTasks: number;
  activeProjects: number;
}

export const PROJECT_LEAD_KEYS = ["project-leads"];

/**
 * Who gets the project when a client accepts a quotation: the person on this list with the fewest
 * open tasks, a tie going to the higher place. `next` is who would get it right now.
 */
export const useProjectLeads = () =>
  useQuery({ queryKey: ["project-leads"], queryFn: () => api<{ leads: ProjectLead[]; next: { employeeId: string; name: string } | null }>("project-leads") });
