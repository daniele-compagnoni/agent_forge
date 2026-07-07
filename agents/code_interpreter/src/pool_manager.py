"""
Percorso: agents/code_interpreter/src/pool_manager.py
Autore: Daniele Compagnoni
Descrizione: Warm Pool di container Docker per l'esecuzione sicura del codice utente.
    Pre-alloca container isolati, esegue il codice e li distrugge dopo ogni run.
"""

import base64
import json
import uuid
from pathlib import Path

import docker

from .config import (
    DOCKER_IMAGE,
    EXECUTION_TIMEOUT,
    POOL_SIZE,
    SANDBOX_CPU_QUOTA,
    SANDBOX_MEM_LIMIT,
)


# Caricamento del profilo Seccomp al momento dell'import del modulo.
# Il percorso è calcolato in modo relativo alla posizione di questo file:
#   agents/code_interpreter/src/  (.parent)
#   agents/code_interpreter/      (.parent.parent)
#   agents/                       (.parent.parent.parent)
#   <project_root>/               (.parent.parent.parent.parent)
#   <project_root>/sandbox/seccomp_profile.json
# Nessun path assoluto: il profilo viene passato inline come stringa JSON
# all'API Docker, bypassando la necessità che il path sia visibile al daemon host.
_SECCOMP_PROFILE_PATH = Path(__file__).parent.parent.parent.parent / "sandbox" / "seccomp_profile.json"
try:
    with open(_SECCOMP_PROFILE_PATH, "r", encoding="utf-8") as _f:
        _SECCOMP_JSON_STR = json.dumps(json.load(_f))
except Exception as _e:
    import warnings
    warnings.warn(
        f"[WarmSandboxManager] Impossibile caricare seccomp_profile.json: {_e}. "
        "Il container girerà con il profilo seccomp di default di Docker."
    )
    _SECCOMP_JSON_STR = None


def _put_file(container, content_bytes: bytes, filename: str) -> None:
    """Scrive content_bytes come filename in /tmp/workspace via exec_run.

    put_archive non può scrivere su mount tmpfs in container con read_only=True
    (limitazione dell'API Docker: controlla il flag rootfs prima di permettere
    la scrittura, ignorando i mount sovrapposti scrivibili).
    Base64 usa solo [A-Za-z0-9+/=]: sicuro all'interno di stringhe shell single-quoted.
    """
    b64_data = base64.b64encode(content_bytes).decode('ascii')
    CHUNK = 32_768  # ben sotto ARG_MAX di Linux (~128 KB)

    if len(b64_data) <= CHUNK:
        result = container.exec_run(
            ["sh", "-c", f"printf '%s' '{b64_data}' | base64 -d > /tmp/workspace/{filename}"]
        )
        if result.exit_code != 0:
            raise RuntimeError(f"_put_file fallito per {filename}: {result.output}")
        return

    # Payload grande: accumula chunk in un file b64 temporaneo, poi decodifica in un'unica passata
    container.exec_run(["sh", "-c", f"printf '' > /tmp/workspace/{filename}.b64tmp"])
    for i in range(0, len(b64_data), CHUNK):
        chunk = b64_data[i:i + CHUNK]
        container.exec_run(["sh", "-c", f"printf '%s' '{chunk}' >> /tmp/workspace/{filename}.b64tmp"])
    result = container.exec_run(
        ["sh", "-c", f"base64 -d /tmp/workspace/{filename}.b64tmp > /tmp/workspace/{filename} && rm /tmp/workspace/{filename}.b64tmp"]
    )
    if result.exit_code != 0:
        raise RuntimeError(f"_put_file decodifica fallita per {filename}: {result.output}")


class WarmSandboxManager:
    """
    Pool di container Docker pre-avviati (Warm Pool pattern) per l'esecuzione isolata.

    Riduce la latenza di setup mantenendo container dormienti. Ogni container viene
    distrutto dopo ogni run; un nuovo container viene creato in background per
    ripristinare la dimensione target del pool.
    """

    def __init__(self, image_name: str = DOCKER_IMAGE, pool_size: int = POOL_SIZE) -> None:
        """
        Istanzia il client Docker, esegue la rimozione degli orfani e pre-alloca
        il pool iniziale di container dormienti.

        Args:
            image_name: Immagine Docker da usare per la sandbox.
            pool_size: Numero target di container pre-avviati.
        """
        self.image_name = image_name
        # SECURITY NOTE: docker.from_env() accede a /var/run/docker.sock montato nel container.
        # Il socket Docker conferisce privilegi effettivi di root sull'host.
        # Mitigazione: i container sandbox usano seccomp profile, no-new-privileges e network_disabled.
        self.client = docker.from_env()
        self.pool = []
        self.target_pool_size = pool_size
        # Parametri di resource quota aggiornabili a runtime da maintain_pool_loop
        # senza richiedere un riavvio del servizio.
        self.sandbox_cpu_quota = SANDBOX_CPU_QUOTA
        self.sandbox_mem_limit = SANDBOX_MEM_LIMIT
        self._container_counter = 0
        self.cleanup_orphans()
        self._initialize_pool(pool_size)

    def _initialize_pool(self, size: int) -> None:
        """
        Args:
            size: Numero di container da avviare.
        """
        for _ in range(size):
            self.pool.append(self._create_warm_container())

    def _create_warm_container(self) -> docker.models.containers.Container | None:
        """
        Avvia un container Docker in stato dormiente (tail -f /dev/null).
        Applica: network_disabled, read_only, pids_limit 64, seccomp, tmpfs su
        /tmp/workspace, mem_limit e nano_cpus da configurazione runtime.

        Returns:
            Container Docker, o None se il daemon non è raggiungibile.
        """
        try:
            self._container_counter += 1
            container_name = f"agentforge_sandbox_{self._container_counter}"

            # Conversione del valore CPU (float string) in nano_cpus (int)
            # 1.0 vCPU = 1_000_000_000 nano_cpus
            nano_cpus = int(float(self.sandbox_cpu_quota) * 1_000_000_000)

            # Costruzione della lista security_opt:
            # il profilo seccomp viene passato inline come JSON string,
            # eliminando qualsiasi dipendenza da path assoluti visibili al daemon host.
            security_options = ["no-new-privileges:true"]
            if _SECCOMP_JSON_STR is not None:
                security_options.append(f"seccomp={_SECCOMP_JSON_STR}")

            container = self.client.containers.run(
                self.image_name,
                name=container_name,
                command=["tail", "-f", "/dev/null"],
                detach=True,
                # Resource quotas
                mem_limit=self.sandbox_mem_limit,
                nano_cpus=nano_cpus,
                # Isolation
                network_disabled=True,
                read_only=True,
                pids_limit=64,
                # Security
                security_opt=security_options,
                # Workspace effimero in memoria: nosuid e nodev come hardening aggiuntivo.
                # noexec NON applicato: Python scrive ed esegue bytecode .pyc da questa dir.
                tmpfs={"/tmp/workspace": "rw,size=100m,nosuid,nodev"},
                # Reindirizza la cache matplotlib sul tmpfs scrivibile, evitando il
                # fallback rumoroso su /home/sandbox_user/.config (read-only filesystem).
                environment={"MPLCONFIGDIR": "/tmp/workspace"},
            )
            return container
        except Exception as e:
            # Evitare crash irreversibili durante l'avvio del pool
            print(f"Failed to create warm container: {e}")
            return None

    def execute_code_warm(self, code: str, timeout_seconds: int = EXECUTION_TIMEOUT, previous_state_b64: str = "") -> dict:
        """
        Estrae un container dal pool, esegue il codice tramite un wrapper Python
        (state hydration → exec → figure extraction → state dehydration), poi
        distrugge il container e avvia un nuovo container in background.

        Args:
            code: Codice Python da eseguire.
            timeout_seconds: Limite temporale applicato tramite il comando `timeout`.
            previous_state_b64: Stato pickle/Base64 della sessione precedente.

        Returns:
            dict con campi: status, stdout, stderr, exit_code, figures, state_b64.
            status='ERROR' e stderr descrittivo in caso di fault al setup.
        """
        container = None
        if not self.pool:
            container = self._create_warm_container()
        else:
            container = self.pool.pop(0)

        if not container:
            return {
                "status": "ERROR",
                "stdout": "",
                "stderr": "Impossibile avviare il container Sandbox.",
                "exit_code": -1
            }

        # Scrittura script utente via Docker API (nessun limite di lunghezza argomento shell)
        _put_file(container, code.encode('utf-8'), 'script.py')

        # Lo stato viene scritto come file pickle binario separato: la sua dimensione non
        # influisce sulla lunghezza del comando wrapper né dei comandi di setup.
        if previous_state_b64:
            try:
                state_pkl_bytes = base64.b64decode(previous_state_b64.encode('utf-8'))
                _put_file(container, state_pkl_bytes, 'state_input.pkl')
            except Exception as e:
                print(f"[Pool] Warning: impossibile scrivere stato di ingresso: {e}")

        # Il wrapper legge lo stato da file (non embedded), quindi ha dimensione fissa.
        wrapper_code = """import sys
import pickle
import types

# 1. State Hydration
global_env = {'__name__': '__main__'}
try:
    with open('/tmp/workspace/state_input.pkl', 'rb') as f:
        loaded_env = pickle.load(f)
    global_env.update(loaded_env)
except FileNotFoundError:
    pass
except Exception as e:
    print(f"Warning: Impossibile ripristinare lo stato precedente: {e}", file=sys.stderr)

# Chiude le figure matplotlib eventualmente ripristinate dal pickle: il loro
# unpickling le ri-registra nel figure manager, quindi comparirebbero in
# get_fignums() come grafici vuoti prima ancora che il codice utente giri.
if 'matplotlib.pyplot' in sys.modules:
    sys.modules['matplotlib.pyplot'].close('all')

code = open('/tmp/workspace/script.py').read()
try:
    exec(compile(code, '/tmp/workspace/script.py', 'exec'), global_env)
finally:
    # 2. Extract Figures
    if 'matplotlib.pyplot' in sys.modules:
        plt = sys.modules['matplotlib.pyplot']
        for fig in plt.get_fignums():
            plt.figure(fig).savefig(f'/tmp/workspace/figure_{fig}.png')

    # 3. State Dehydration
    # Esclude matplotlib Artist (Figure, Axes, ecc.) dallo stato: sono picklabili
    # ma al successivo caricamento si ri-registrano nel figure manager e producono
    # grafici vuoti come output della sessione successiva.
    _mpl_artist = None
    try:
        from matplotlib.artist import Artist as _mpl_artist
    except Exception:
        pass

    safe_env = {}
    for k, v in global_env.items():
        if k.startswith('__'):
            continue
        if isinstance(v, (types.ModuleType, types.FunctionType, types.BuiltinFunctionType, type)):
            continue
        if _mpl_artist is not None and isinstance(v, _mpl_artist):
            continue
        try:
            pickle.dumps(v)
            safe_env[k] = v
        except Exception:
            pass

    try:
        with open('/tmp/workspace/state.pkl', 'wb') as f:
            pickle.dump(safe_env, f)
    except Exception as e:
        print(f"Warning: Impossibile salvare lo stato corrente: {e}", file=sys.stderr)
"""
        _put_file(container, wrapper_code.encode('utf-8'), 'wrapper.py')

        try:
            # Esecuzione del wrapper, limitata nel tempo tramite il comando 'timeout' (con kill di fallback)
            exec_result = container.exec_run(
                ["timeout", "-k", "1s", str(timeout_seconds), "python", "/tmp/workspace/wrapper.py"],
                workdir="/tmp/workspace",
                demux=True
            )

            exit_code = exec_result.exit_code
            stdout_bytes, stderr_bytes = exec_result.output if exec_result.output else (None, None)
            
            stdout_str = stdout_bytes.decode('utf-8', errors='ignore') if stdout_bytes else ""
            stderr_str = stderr_bytes.decode('utf-8', errors='ignore') if stderr_bytes else ""

            if exit_code in (124, 137):
                stderr_str += "\nExecution timed out. The process exceeded the maximum allowed time."
                
            status = "SUCCESS" if exit_code == 0 else "ERROR"

            figures = []
            try:
                find_cmd = "bash -c 'for file in *.png; do [ -e \"$file\" ] && echo \"__IMG__\" && base64 -w 0 \"$file\" && echo \"\" && echo \"__END__\"; done'"
                img_result = container.exec_run(find_cmd, workdir="/tmp/workspace")

                if img_result.exit_code == 0:
                    img_out = img_result.output.decode('utf-8').replace('\r\n', '\n')
                    for block in img_out.split('__IMG__\n'):
                        if '__END__' in block:
                            b64_data = block.split('\n__END__')[0].strip()
                            # Rimozione di qualsiasi carattere \r, \n, \s, \t per evitare corruzioni nel Base64
                            b64_clean = "".join(b64_data.split())
                            if b64_clean:
                                figures.append(b64_clean)
            except Exception:
                pass

            new_state_b64 = ""
            try:
                state_cmd = "bash -c '[ -f /tmp/workspace/state.pkl ] && base64 -w 0 /tmp/workspace/state.pkl'"
                state_result = container.exec_run(state_cmd, workdir="/tmp/workspace")
                if state_result.exit_code == 0:
                    new_state_b64 = state_result.output.decode('utf-8').strip()
            except Exception:
                pass

            return {
                "status": status,
                "stdout": stdout_str.strip(),
                "stderr": stderr_str.strip(),
                "exit_code": exit_code,
                "figures": figures,
                "state_b64": new_state_b64
            }

        except Exception as e:
            return {
                "status": "ERROR",
                "stdout": "",
                "stderr": str(e),
                "exit_code": -1
            }

        finally:
            try:
                container.remove(force=True)
                print(f"[Pool] Container {container.name} rimosso.")
            except Exception as e:
                print(f"[Pool] ERRORE rimozione {container.name}: {e}")

            if len(self.pool) < self.target_pool_size:
                new_container = self._create_warm_container()
                if new_container:
                    self.pool.append(new_container)

    def cleanup_orphans(self) -> None:
        """
        Rimuove tutti i container agentforge_sandbox* non presenti nel pool attivo.
        Gestisce orfani da crash o riavvii improvvisi del servizio.
        """
        active_ids = {c.id for c in self.pool if c is not None}
        for c in self.client.containers.list(
            all=True,
            filters={"name": "agentforge_sandbox"}
        ):
            if c.id not in active_ids:
                try:
                    c.remove(force=True)
                    print(f"[Pool] Orfano rimosso: {c.name}")
                except Exception as e:
                    print(f"[Pool] Errore rimozione orfano {c.name}: {e}")

    def adjust_pool_size(self, new_size: int) -> None:
        """
        Aggiorna target_pool_size e allinea il pool attuale alla nuova dimensione.
        Crea container mancanti (scale up) o li rimuove (scale down).

        Args:
            new_size: Nuova dimensione target; il minimo applicato è 1.
        """
        if new_size < 1:
            new_size = 1  # Mantieni almeno un container warm
            
        self.target_pool_size = new_size
        current_size = len(self.pool)
        
        if current_size < new_size:
            # Scalare UP
            for _ in range(new_size - current_size):
                new_c = self._create_warm_container()
                if new_c:
                    self.pool.append(new_c)
        elif current_size > new_size:
            # Scalare DOWN
            excess = current_size - new_size
            for _ in range(excess):
                c = self.pool.pop()
                if c:
                    try:
                        c.remove(force=True)
                    except:
                        pass

    def get_all_stats(self) -> list:
        """
        Interroga il daemon Docker per le metriche di ogni container sandbox attivo.

        Returns:
            Lista di dict con campi: id (nome container), cpu_percent, mem_mb.
        """
        stats = []
        for c in self.client.containers.list(filters={"ancestor": self.image_name}):
            if c.status == "running":
                try:
                    c_stats = c.stats(stream=False)
                    
                    # CPU Calculation
                    cpu_delta = c_stats['cpu_stats']['cpu_usage']['total_usage'] - c_stats['precpu_stats']['cpu_usage'].get('total_usage', 0)
                    system_cpu_delta = c_stats['cpu_stats'].get('system_cpu_usage', 0) - c_stats['precpu_stats'].get('system_cpu_usage', 0)
                    number_cpus = c_stats['cpu_stats'].get('online_cpus', 1)
                    
                    cpu_percent = 0.0
                    if system_cpu_delta > 0.0 and cpu_delta > 0.0:
                        cpu_percent = (cpu_delta / system_cpu_delta) * number_cpus * 100.0

                    # Mem Calculation
                    mem_usage = c_stats['memory_stats'].get('usage', 0)
                    mem_mb = mem_usage / (1024 * 1024)

                    stats.append({
                        "id": c.name,
                        "cpu_percent": round(cpu_percent, 2),
                        "mem_mb": round(mem_mb, 2)
                    })
                except Exception:
                    pass
        return stats

    def shutdown(self) -> None:
        """
        Distrugge tutti i container nel pool e pulisce eventuali orfani.
        Da chiamare allo spegnimento del microservizio.
        """
        print("[Pool] Shutting down. Removing all sandbox containers...")
        for c in self.pool:
            if c is not None:
                try:
                    c.remove(force=True)
                    print(f"[Pool] Container {c.name} rimosso.")
                except Exception as e:
                    print(f"[Pool] Errore rimozione container {c.name}: {e}")
        self.pool.clear()
        
        # Rimuove tutti gli altri container sandbox
        for c in self.client.containers.list(all=True, filters={"name": "agentforge_sandbox"}):
            try:
                c.remove(force=True)
                print(f"[Pool] Container rimosso in shutdown: {c.name}")
            except Exception as e:
                print(f"[Pool] Errore rimozione container in shutdown {c.name}: {e}")

