import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight, Github, Linkedin } from "lucide-react";
import { PublicPageContainer, PublicSection } from "@/components/layout/containers";
import { PublicHeader } from "@/components/layout/public-header";
import { PublicFooter } from "@/components/layout/public-footer";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

export const metadata: Metadata = {
  title: "Meet the Team | WarmBridge",
  description: "Meet the two developers bringing WarmBridge to life and discover their shared journey from idea to impact."
};

const developers = [
  {
    name: "Avinash Kumar Sharma",
    title: "Full-Stack Developer (Java & React) & AI Engineer",
    photo: "/team/avinash.webp",
    alt: "Avinash Kumar Sharma wearing a black shirt against a dark background",
    position: "object-[center_12%]",
    bio: "Full-stack developer building production-ready web apps, cloud workflows, and AI tools with Java, Spring Boot, React, and AWS. Focused on turning complex ideas into clean, fast software.",
    github: "https://github.com/Avinash-tech07",
    linkedin: "https://www.linkedin.com/in/avinashkumarsharmaa/"
  },
  {
    name: "Prajwal",
    title: "Full-Stack Developer & AI Engineer",
    photo: "/team/prajwal.webp",
    alt: "Prajwal wearing glasses and a turquoise shirt outdoors",
    position: "object-[center_43%]",
    bio: "Final-year Computer Science Engineering student focused on Full-Stack Development and Generative AI. Experienced in building modern web applications, AI-powered tools, and intelligent solutions using technologies like React, Node.js, LangChain, and LangGraph.",
    github: "https://github.com/Prajwal-dev-dsa",
    linkedin: "https://www.linkedin.com/in/prajwald01/"
  }
] as const;

export default function TeamPage() {
  return (
    <div className="flex min-h-screen flex-col bg-light-surface-subtle text-light-on-surface">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-wb-sm focus:left-wb-sm focus:z-50 focus:rounded-btn focus:bg-primary-blue focus:px-wb-base focus:py-wb-sm focus:text-on-primary-blue"
      >
        Skip to main content
      </a>
      <PublicHeader />
      <main id="main-content" className="flex-1">
        <section className="border-b border-light-border bg-primary-tint py-wb-2xl text-center lg:py-wb-3xl">
          <PublicPageContainer className="flex flex-col items-center gap-wb-md">
            <p className="text-label-sm text-primary-blue">THE PEOPLE BEHIND WARMBRIDGE</p>
            <h1 className="text-display-xl-mobile text-on-primary-tint lg:text-display-xl">
              Two Minds. One Mission.
            </h1>
            <p className="text-body-lg text-light-on-surface-muted">
              Meet the people bringing WarmBridge to life.
            </p>
          </PublicPageContainer>
        </section>

        <PublicSection className="py-wb-xl lg:py-wb-2xl">
          <PublicPageContainer>
            <div className="mx-auto grid max-w-5xl gap-wb-lg md:grid-cols-2 lg:gap-wb-xl">
              {developers.map((developer) => (
                <Card key={developer.name} className="flex min-w-0 flex-col overflow-hidden transition-shadow hover:shadow-elevated">
                  <div className="relative aspect-[4/3] overflow-hidden bg-light-surface-subtle">
                    <Image
                      src={developer.photo}
                      alt={developer.alt}
                      fill
                      sizes="(min-width: 768px) 480px, calc(100vw - 32px)"
                      className={"object-cover " + developer.position}
                    />
                  </div>
                  <div className="flex flex-1 flex-col gap-wb-base p-wb-lg lg:p-wb-xl">
                    <div className="flex flex-col gap-wb-xs">
                      <h2 className="text-headline-md">{developer.name}</h2>
                      <p className="text-label-lg text-primary-blue">{developer.title}</p>
                    </div>
                    <p className="flex-1 text-body-md text-light-on-surface-muted">{developer.bio}</p>
                    <div className="flex flex-wrap gap-wb-sm border-t border-light-border pt-wb-base">
                      <a href={developer.github} target="_blank" rel="noopener noreferrer" aria-label={developer.name + " on GitHub (opens in a new tab)"} className={buttonVariants({ variant: "outline", size: "compact" })}>
                        <Github size={18} aria-hidden="true" /> GitHub
                      </a>
                      <a href={developer.linkedin} target="_blank" rel="noopener noreferrer" aria-label={developer.name + " on LinkedIn (opens in a new tab)"} className={buttonVariants({ variant: "outline", size: "compact" })}>
                        <Linkedin size={18} aria-hidden="true" /> LinkedIn
                      </a>
                    </div>
                  </div>
                </Card>
              ))}
            </div>
          </PublicPageContainer>
        </PublicSection>

        <PublicSection className="border-t border-light-border bg-light-surface">
          <PublicPageContainer className="flex flex-col items-center">
            <div className="flex w-full max-w-3xl flex-col gap-wb-lg">
              <h2 className="text-headline-lg-mobile lg:text-headline-lg">Built Together, From Idea to Impact</h2>
              <p className="text-body-lg text-light-on-surface-muted">
                WarmBridge began with one shared belief: technology should make acts of kindness easier to coordinate and verify. Together, we designed the donation-to-delivery journey, shaped each user experience, guided AI-assisted development, tested critical workflows, and worked through the challenges of deploying a cloud-powered application.
              </p>
              <p className="text-body-lg text-light-on-surface-muted">
                From the first idea to the final verified blanket handover, WarmBridge has been a collaborative effort built around one mission — making every blanket count.
              </p>
              <div className="rounded-lg border border-light-border bg-primary-tint p-wb-lg text-body-md text-on-primary-tint">
                Avinash and Prajwal jointly planned, directed, tested, debugged, and deployed WarmBridge, using Google Antigravity and OpenAI Codex as AI development tools.
              </div>
              <Link href="/" className={buttonVariants({ variant: "default", size: "default", className: "self-start" })}>
                Explore WarmBridge <ArrowRight size={18} aria-hidden="true" />
              </Link>
            </div>
          </PublicPageContainer>
        </PublicSection>
      </main>
      <PublicFooter />
    </div>
  );
}
