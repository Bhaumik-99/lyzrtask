'use client';

import React, { createContext, useContext, useState } from 'react';
import { TARNFIELD_PERSONAS } from '@/lib/domain/authority';
import type { UserPersona } from '@/lib/types';

interface PersonaContextValue {
  persona: UserPersona;
  setPersonaId: (id: string) => void;
  allPersonas: UserPersona[];
}

const PersonaContext = createContext<PersonaContextValue>({
  persona: TARNFIELD_PERSONAS[1],
  setPersonaId: () => {},
  allPersonas: TARNFIELD_PERSONAS,
});

export function PersonaProvider({ children }: { children: React.ReactNode }) {
  // Default to Elena Rostova (Commercial Underwriter) so authority guardrails and decisions are immediately clear
  const [personaId, setPersonaId] = useState<string>('uw-elena');
  const persona = TARNFIELD_PERSONAS.find((p) => p.id === personaId) ?? TARNFIELD_PERSONAS[1];

  return (
    <PersonaContext.Provider
      value={{
        persona,
        setPersonaId,
        allPersonas: TARNFIELD_PERSONAS,
      }}
    >
      {children}
    </PersonaContext.Provider>
  );
}

export function usePersona() {
  return useContext(PersonaContext);
}
