"""
Percorso: scripts/setup_env.py
Autori: Daniele Compagnoni, Michele Pio Forlani, Salvatore Iavarone
Descrizione: Copia `.env.example` in `.env` se il file di configurazione locale è assente.
    Da eseguire dopo il clone iniziale.
"""

import os
import shutil

def main():
    if not os.path.exists(".env"):
        shutil.copy(".env.example", ".env")
        print("File .env creato da .env.example. Modificalo con le tue impostazioni.")
    else:
        print("File .env già esistente. Salto la creazione.")

if __name__ == "__main__":
    main()
