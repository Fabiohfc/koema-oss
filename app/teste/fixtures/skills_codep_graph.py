#!/usr/bin/env python3
r"""Skill<->skill co-dependency graph over the FULL Koema arsenal — from real bodies.

Sources:
  1. C:\Users\usuario\Documents\Antigravity\KOEMA\.agent\skills\**\SKILL.md  (sparse clone
     of usuario/koema — the repaired migration; ~1785 real bodies)
  2. C:\Users\usuario\.claude\skills\*\SKILL.md                              (43 installed)
  3. KOEMA_INDEX.tsv leftovers (name+desc only, no body on disk)

Edge classes, strongest first:
  declared : this skill's BODY mentions the other skill by name (hyphenated token or
             skills/<name> path). Read from content — real chaining intent.
  curated  : hand-verified families (I read them; they chain on a job).
  thematic : top-K nearest by token similarity of name+description+category. Topic
             proximity only — NOT verified chaining.

Per skill writes <hub>\skills\skill_<name>.md (tags: [skill], category property) and a
machine lookup <hub>\skills_codep.json: name -> {category, declared, curated, thematic}.

Usage: python skills_codep_graph.py            # dry-run
       python skills_codep_graph.py --apply
"""
import os, re, sys, json, glob
from collections import defaultdict, Counter

HUB = os.path.join(os.path.expanduser("~"), ".claude", "koema-memory")
SKILLS_DIR = os.path.join(HUB, "skills")
TSV = os.path.join(os.path.expanduser("~"), ".claude", "koema-index", "KOEMA_INDEX.tsv")
HOME = os.path.expanduser("~")
ROOTS_CFG = os.path.join(os.path.dirname(os.path.abspath(__file__)), "koema_roots.json")
# Raizes vindas do registro CANONICO, nao mais chumbadas aqui. Antes eram 2 constantes e o
# build_index.py tinha outra lista: o grafo via 2126 skills, o TSV 2510, ninguem reconciliava
# -- era a causa de eu perder onde as skills moram. Fabio 25-07.
with open(ROOTS_CFG, encoding="utf-8") as _f:
    _cfg = json.load(_f)
ROOTS = [(os.path.join(HOME, *r["path"].split("\\")), r["src"]) for r in _cfg["roots"]]
EXCLUDE = [s.lower() for s in _cfg["exclude_substrings"]]
DATE = "2026-07-22"
TOP_K = 4
MIN_SCORE = 0.15
PREFIX_BONUS = 0.30
MAX_POSTING = 150   # tokens shared by more skills than this are too generic to signal

FAMILIES = {
    "doc-deliverable": ["docx", "pdf", "pptx", "xlsx", "slides", "internal-comms", "doc-coauthoring",
                         "nutrient-document-processing"],
    "enterprise-ops": ["falconi-ops", "kaizen", "quality-nonconformance", "returns-reverse-logistics",
                        "customs-trade-compliance", "inventory-demand-planning"],
    # --- famílias que existem só pra ANCORAR ilha desconectada na espinha (25-07).
    # A analise de componentes achou 49 ilhas; estas eram as 5 maiores. Cada linha aqui
    # colapsa uma ilha inteira no componente principal.
    "3d-shader": ["threejs-fundamentals", "threejs-animation", "threejs-geometry", "threejs-materials",
                   "threejs-textures", "threejs-loaders", "threejs-interaction", "threejs-skills",
                   "shader-dev", "shader-programming-glsl", "3d-web-experience", "3d-games",
                   "spline-3d-integration", "interaction-design", "design-system"],
    "desktop-ui": ["avalonia-zafiro-development", "avalonia-layout-zafiro", "avalonia-viewmodels-zafiro",
                    "hig-components-content", "hig-components-controls", "hig-components-dialogs",
                    "ui-styling", "visual-design-foundations"],
    "scraping-intel": ["apify-actor-development", "apify-audience-analysis", "apify-competitor-intelligence",
                        "apify-content-analytics", "apify-brand-reputation-monitoring", "agent-reach",
                        "market-research"],
    # ancorada 25-07: a ponte PT->EN revelou cirq/qiskit no arsenal, em ilha (grau 1).
    # "quantica" nunca casava com "quantum" -- capacidade real e invisivel.
    "quantum-ciencia": ["cirq", "qiskit", "sympy", "statsmodels", "scientific-writing",
                         "scholar-evaluation", "latex-paper-conversion", "biopython", "scanpy"],
    "health-data": ["ai-analyzer", "fitness-analyzer", "goal-analyzer", "nutrition-analyzer",
                     "endocrinology-specialist", "skin-health-analyzer", "wellally-tech",
                     "healthcare-eval-harness", "family-health-analyzer", "health-trend-analyzer",
                     "mental-health-analyzer", "occupational-health-analyzer", "oral-health-analyzer",
                     "sexual-health-analyzer", "travel-health-analyzer"],
    # --- 2a rodada de ancoragem (25-07, apos a classe fallback): cada linha aqui colapsa
    # uma ILHA inteira no componente principal. Ilha = tem aresta entre si e nenhum caminho
    # ate a espinha, ou seja invisivel a navegacao igual no solto.
    "bioinformatica": ["ngs-analysis-router", "ngs-fastq-qc", "ngs-bulk-rnaseq", "ngs-scrna-seq",
                        "ngs-dna-variant-calling", "ngs-dna-germline-variants", "ngs-dna-somatic-variants",
                        "ngs-dna-umi-panel-variants", "ngs-epigenomics-peaks", "ngs-atacseq-peaks-qc",
                        "ngs-chip-cutrun-peaks-qc", "ngs-amplicon-microbiome", "ngs-shotgun-metagenomics",
                        "ngs-bcl-to-fastq", "ngs-bulk-rnaseq-counts-qc", "ngs-runtime-env",
                        "ngs-bulk-rnaseq-differential-expression", "scrna-seq-qc",
                        "boltz-structure-and-binding", "boltz-protein-design", "boltz-protein-screen",
                        "boltz-small-molecule-design", "boltz-small-molecule-screen",
                        "boltz-small-molecule-adme", "boltz-cli-setup", "boltz-check-status",
                        "biopython", "scanpy", "statsmodels"],
    "product-planning": ["prioritization-frameworks", "outcome-roadmap", "prioritize-assumptions",
                          "prioritize-features", "analyze-feature-requests", "analyze-project",
                          "aegisops-ai", "job-stories", "user-stories", "wwas",
                          "opportunity-solution-tree", "blueprint"],
    "automacao-nocode": ["n8n-workflow-patterns", "n8n-node-configuration", "n8n-code-python",
                          "n8n-code-javascript", "n8n-expression-syntax", "n8n-validation-expert",
                          "n8n-mcp-tools-expert", "enterprise-api-gateway", "github-workflow-automation"],
    "microsoft-365": ["sharepoint", "sharepoint-site-discovery", "sharepoint-spreadsheets",
                       "sharepoint-spreadsheet-formula-builder", "sharepoint-word-docs",
                       "sharepoint-powerpoint", "sharepoint-shared-doc-maintenance",
                       "xlsx", "docx", "pptx"],
    "notebook-data": ["deepnote", "deepnote-notebooks", "deepnote-notebook-editing",
                       "deepnote-data-execution", "deepnote-links", "polars", "plotly"],
    "fundos-mercado": ["fund-screener", "fund-comparison", "fund-summarizer", "quant-analyst",
                        "alpha-vantage", "backtesting-frameworks"],
    "plataformas-dev": ["base44-sdk", "base44-cli", "base44-troubleshooter", "hyperframes",
                         "hyperframes-cli", "hyperframes-registry", "hexagonal-architecture"],
    "skill-admin": ["skill-manager", "disable", "uninstall", "config-gc", "skill-stocktake",
                     "auto-updater"],
    "lightning-btc": ["lightning-architecture-review", "lightning-channel-factories",
                       "lightning-factory-explainer", "solidity-security"],
    # --- 3a rodada (25-07): ancora as ilhas que sobraram depois do parser de bloco.
    # Cada linha = uma familia real que ja existia no disco e nao tinha ponte pra espinha.
    "odoo-erp": ["odoo-module-developer", "odoo-orm-expert", "odoo-xml-views-builder", "odoo-qweb-templates", "odoo-security-rules", "odoo-rpc-api", "odoo-accounting-setup", "odoo-hr-payroll-setup", "odoo-inventory-optimizer", "odoo-manufacturing-advisor", "odoo-purchase-workflow", "odoo-sales-crm-expert", "odoo-project-timesheet", "odoo-ecommerce-configurator", "odoo-shopify-integration", "odoo-woocommerce-bridge", "odoo-edi-connector", "odoo-l10n-compliance", "odoo-migration-helper", "odoo-upgrade-advisor", "odoo-performance-tuner", "odoo-docker-deployment", "odoo-backup-strategy", "odoo-automated-tests", "sap-b1-specialist", "enterprise-api-gateway"],
    "catalogo-externo": ["agentfolio", "awesome-agent-skills", "awesome-ai-agents", "awesome-ai-tools-for-game-dev", "awesome-claude-code", "wshobson-agents", "koema-agent-forge"],
    "obsidian-vault": ["obsidian-markdown", "obsidian-cli", "obsidian-bases", "obsidian-clipper-template-creator", "knowledge-ops", "graphify"],
    "reversa-binario": ["systematic-debugging", "evidence-driven-problem-solving", "binary-analysis-patterns", "anti-reversing-techniques", "dwarf-expert", "firmware-analyst", "protocol-reverse-engineering", "reverse-engineer", "reverse-engineer-anything"],
    "rotina-diaria": ["morning-briefing", "eod-wrapup", "batch-draft-writer", "daily", "daily-news-report", "internal-comms", "koema-handoff"],
    "gp-portfolio": ["chronograph-cashflow-forecast", "chronograph-gp-meeting-prep", "chronograph-portfolio-company-one-pager", "investor-materials", "financial-modeling"],
    "gtm-metricas": ["gtm-motions", "gtm-strategy", "metrics-dashboard", "ideal-customer-profile", "value-proposition", "value-prop-statements", "north-star-metric", "market-sizing"],
    "asset-visual": ["iconsax-library", "unsplash-integration", "vizcom", "ai-image-generation", "banner-design"],
    "agent-frameworks": ["MetaGPT", "autogen", "agentmail", "agentphone", "koema-agent-forge", "bdi-mental-states"],
    "extracao-comportamento": ["bdistill-behavioral-xray", "bdistill-knowledge-extraction", "meeting-insights-analyzer", "book-to-skills"],
    "logistica": ["carrier-relationship-management", "logistics-exception-management", "returns-reverse-logistics", "customs-trade-compliance", "inventory-demand-planning"],
    "embedded-maker": ["verification-before-completion", "blueprint", "cardputer-buddy", "m5-onboard", "arm-cortex-expert", "earllm-build"],
    "upgrade-plugin": ["upgrade", "notfair-upgrade-skill", "upgrade-stripe", "skill-manager", "auto-updater"],
    "unity-reflexao": ["reflection-method-call", "reflection-method-find", "ping", "unity-mcp", "unity-developer"],
    # --- 4a rodada (25-07): cada familia leva uma PONTE ja no componente principal.
    # Licao: familia sem ponte forma clique e CONTINUA ilha. Foi o erro da 3a rodada.
    "security-appsec": ["red-team-tactics", "red-team-tools", "attack-tree-construction", "stride-analysis-patterns", "constant-time-analysis", "burpsuite-project-parser", "systematic-debugging"],
    "crypto-web3": ["lightning-architecture-review", "lightning-channel-factories", "lightning-factory-explainer", "solidity-security", "evm-token-decimals", "maxia", "crypto-bd-agent", "emblemai-crypto-wallet", "financial-modeling"],
    "pessoas-juridico": ["leave-tracker", "log-leave", "worker-classification", "wage-hour-qa", "claude-legal-skill"],
    "compliance-regulatorio": ["fda-food-safety-auditor", "fda-medtech-compliance-auditor", "quality-nonconformance", "customs-trade-compliance"],
    "video-avatar": ["heygen-avatar", "heygen-video", "videodb", "videodb-skills", "remotion-video-creation", "web-artifacts-builder"],
    "godot": ["godot-4-migration", "godot-gdscript-patterns", "3d-games", "game-dev-pro"],
    "revisao-texto": ["citations", "template", "grammar-check", "professional-proofreader", "avoid-ai-writing", "beautiful-prose", "internal-comms"],
    "sintese-reuniao": ["summarize-interview", "summarize-meeting", "meeting-insights-analyzer", "internal-comms"],
    "pesquisa-usuario": ["user-personas", "user-segmentation", "ideal-customer-profile", "market-research"],
    "ui-generativa": ["magic-animator", "magic-ui-generator", "motion-patterns", "frontend-design"],
    "infra-runtime": ["varlock", "varlock-claude-skill", "dynamo-interconnect-check",
                      "dynamo-router-starter", "devcontainer-setup", "sre-observability-patterns",
                      "hook-development"],
    "corp-governance": ["board-minutes", "international-expansion", "expansion-kickoff",
                         "expansion-update", "matter-briefing", "investor-materials",
                         "internal-comms", "written-consent"],
    "design-visual": ["geist", "geistdocs", "design", "design-system", "banner-design", "canvas-design", "algorithmic-art",
                       "frontend-design", "ui-styling", "theme-factory", "brand", "brand-guidelines",
                       "slides", "web-artifacts-builder"],
    "cc-authoring": ["agent-development", "command-development", "hook-development", "skill-development",
                      "skill-creator", "plugin-structure", "plugin-settings", "mcp-builder",
                      "mcp-integration", "writing-skills"],
    "eng-quality": ["systematic-debugging", "verification-before-completion", "webapp-testing",
                     "evidence-driven-problem-solving", "simplify-code", "kaizen",
                     "receiving-code-review"],
    "decision-advisory": ["the-council", "sales-council", "claude-legal-skill"],
    "comms-compression": ["caveman", "caveman-compress", "internal-comms"],
    "research-knowledge": ["agent-reach", "graphify", "claude-api"],
    "games": ["koema-gamedev-pipeline", "palworld-modding", "algorithmic-art"],
    "slack": ["slack-gif-creator", "internal-comms"],
    # self-evolution: o loop fechado do meu aprendizado, na ordem dos estagios.
    # Curado a mao 25-07 porque NENHUM SKILL.md do loop cita o irmao pelo nome ->
    # 'declared' ficava [] e 'autoresearch' (nome sem prefixo koema-, sem bonus) virava
    # no ORFAO: invisivel pra pergunta "o que voce tem pra aprendizado".
    # Fonte da ordem: reference_self_evolution_loop (hub).
    "self-evolution": ["autoresearch", "koema-instincts", "koema-challenge", "koema-audit",
                        "deep-research", "skill-creator", "agent-self-evaluation", "growth-log",
                        "koema-convergence-loop", "book-to-skills", "evidence-driven-problem-solving"],
    "finance-data": ["duckdb-pipeline-patterns", "polars", "xlsx", "sap-b1-specialist",
                      "financial-workpapers", "alpha-vantage", "backtesting-frameworks",
                      "quant-analyst", "statsmodels", "seaborn", "plotly", "kpi-dashboard-design",
                      "build-dashboard", "snowflake-development", "invoice-organizer"],
    "web-ui-craft": ["impeccable-playbook", "uxui-principles", "make-interfaces-feel-better",
                      "visual-design-foundations", "design-spells", "ui-styling", "frontend-design",
                      "design-system", "theme-factory", "motion-patterns"],
    "agent-memory-context": ["ck", "knowledge-ops", "diary", "clarity-gate", "akf-trust-metadata",
                              "graphify", "notebooklm", "defuddle", "config-gc", "skill-stocktake"],
    "agent-harness": ["gan-style-harness", "loop-design-check", "koema-convergence-loop",
                       "autoresearch", "koema-agent-forge", "bdi-mental-states",
                       "dynamic-workflow-mode", "blueprint", "safety-guard", "yes-md"],
}

# --- BRANCHES: a camada acima de FAMILIES. 5 ramos por TIPO de demanda (nao por dominio).
# Dominio e profundidade DENTRO do ramo. Fonte: reference_skill_tree_navegacao (hub, 25-07).
# Uma familia pode servir mais de um ramo (juncao); o campo 'branch' no json lista todos.
BRANCHES = {
    "I-NUMERO":     ["crypto-web3", "logistica", "gp-portfolio", "odoo-erp", "finance-data", "doc-deliverable", "microsoft-365", "notebook-data",
                      "fundos-mercado"],
    "II-CONSTRUIR": ["infra-runtime", "godot", "crypto-web3", "unity-reflexao", "embedded-maker", "odoo-erp", "eng-quality", "cc-authoring", "games", "3d-shader", "desktop-ui",
                      "automacao-nocode", "plataformas-dev", "product-planning",
                      "lightning-btc"],
    "III-COMUNICAR": ["ui-generativa", "sintese-reuniao", "revisao-texto", "video-avatar", "asset-visual", "rotina-diaria", "doc-deliverable", "design-visual", "web-ui-craft", "comms-compression", "slack",
                       "desktop-ui", "corp-governance", "microsoft-365"],
    "IV-INVESTIGAR": ["pesquisa-usuario", "compliance-regulatorio", "pessoas-juridico", "security-appsec", "extracao-comportamento", "gtm-metricas", "reversa-binario", "obsidian-vault", "research-knowledge", "eng-quality", "decision-advisory", "agent-memory-context",
                       "scraping-intel", "health-data", "quantum-ciencia", "bioinformatica",
                       "product-planning"],
    "V-EVOLUIR":    ["upgrade-plugin", "agent-frameworks", "obsidian-vault", "catalogo-externo", "self-evolution", "agent-harness", "cc-authoring", "agent-memory-context",
                      "skill-admin"],
}

# --- D470 (12-11-2026): 89 nos sem ramo + 3 isolados do selfcheck. Familias pequenas (clique
# curto) que ancoram cada ilha no ramo certo; membros ja existentes ligam a ilha a espinha.
# D472: ucp e cuopt-user-rules em II, vision-analysis em IV -- familia de 1 membro (semente
# sem aresta curada, para nao ligar skills sem relacao).
_D470 = {
    "II-CONSTRUIR": {
        "netlify": ["netlify-ai-gateway", "netlify-blobs", "netlify-caching", "netlify-cli-and-deploy",
                    "netlify-config", "netlify-deploy", "netlify-edge-functions", "netlify-forms",
                    "netlify-frameworks", "netlify-functions", "netlify-identity", "netlify-image-cdn"],
        "edge-hosting": ["workers-best-practices", "wrangler", "routing-middleware", "runtime-cache"],
        "expo-mobile": ["expo-api-routes", "expo-cicd-workflows", "expo-deployment", "expo-dev-client",
                        "expo-module", "expo-tailwind-setup", "expo-ui-jetpack-compose",
                        "expo-ui-swift-ui", "upgrading-expo"],
        "wix": ["wix-app", "wix-design-system", "wix-headless", "wix-manage"],
        "openai-plataforma": ["openai-docs", "openai-api-troubleshooting", "openai-platform-api-key",
                              "openai-ads-conversions-setup", "chatgpt-app-submission"],
        "zoom-sdk": ["rivet-sdk", "scribe", "rtms", "zoom-general"],
        "frontend-tooling": ["storybook", "replayio", "webapp-testing"],
        "pagamentos-stripe": ["connect-recommend", "stripe-integration", "stripe-best-practices"],
        "nvidia-aiq": ["aiq-deploy", "aiq-research"],   # juncao: deploy (II) + pesquisa (IV)
        "ucp-comercio": ["ucp"],
        "nvidia-cuopt": ["cuopt-user-rules"],
    },
    "I-NUMERO": {
        "moodys-credito": ["moody-s-company-analysis", "moody-s-earnings-brief", "moody-s-explore-mcp",
                           "moody-s-issuer-brief", "moody-s-peer-analysis", "moody-s-rating-analysis",
                           "moody-s-sector-brief", "fa-jobs-to-be-done"],
        "earnings-equity": ["earnings-flash", "earnings-prep", "earnings-review", "bull-bear",
                            "guidance-tracker"],
        "dados-warehouse": ["bigquery", "bigquery-data-transfer-service", "snowflake-development"],
        "dataviz-estatistica": ["dashboards-and-real-time-visualization",
                                "statistical-and-uncertainty-visualization", "kpi-dashboard-design"],
    },
    "III-COMUNICAR": {
        "asset-icone": ["favicon", "iconsax-library"],
        "traducao-documento": ["visa-doc-translate", "pdf"],
        "video-narrado": ["faceless-channel", "narrator", "subtitles", "connect-chatcut-desktop",
                          "remotion-video-creation"],
    },
    "IV-INVESTIGAR": {
        "genetica-phewas": ["biobankjapan-phewas-skill", "finngen-phewas-skill", "tpmi-phewas-skill",
                            "ukb-topmed-phewas-skill", "gtex-eqtl-skill"],
        "matematica-pesquisa": ["siege", "solo"],
        "product-analytics": ["cohort-analysis", "mixpanelyst", "metrics-dashboard"],
        "nvidia-aiq": ["aiq-deploy", "aiq-research"],
        "leitura-imagem": ["vision-analysis"],
    },
    "V-EVOLUIR": {
        "opencompany-agente": ["opencompany-advisor", "opencompany-agentic-loop-skill",
                               "opencompany-code-mode-skill", "opencompany-compaction-skill",
                               "opencompany-error-recovery-skill", "opencompany-humanify-skill",
                               "opencompany-multi-tool-orchestration-skill",
                               "opencompany-progressive-discovery-skill",
                               "opencompany-rlm-reasoning-skill", "opencompany-subagent-skill",
                               "opencompany-vision-skill", "opencompany-write-todos-skill"],
        "paseo-orquestracao": ["paseo", "paseo-advisor", "paseo-committee", "paseo-handoff",
                               "paseo-help", "paseo-plugin"],
    },
}
for _b, _fams in _D470.items():
    for _f, _ms in _fams.items():
        assert _f not in FAMILIES or FAMILIES[_f] == _ms, "D470: familia ja existe: " + _f
        FAMILIES[_f] = _ms
        BRANCHES[_b].append(_f)

# --- TRILHAS: a disciplina de CARREGAMENTO, nao decoracao do grafo. Fabio 25-07:
# "e importante ter linhas iniciais basicas para evitar de carregar todas as skills de uma
# vez, ou carregar skill errada, ou nao carregar nenhuma ou fazer voce se perder".
# Regra: de uma demanda entendida eu escolho UMA trilha e carrego SO a cabeca (passo 1).
# Os passos seguintes so entram quando o anterior nao resolveu. Nunca o arsenal inteiro.
# Vem do koema_routing.json -- fonte UNICA. Tinha copia aqui, no build_graph_data.py e no
# skill_route.py: em horas a trilha III divergiu e a pagina publicada ficou velha. E o
# instinct_fonte_unica_de_caminhos batendo de novo, no mesmo dia, feito por mim.
_ROUTING = os.path.join(os.path.dirname(os.path.abspath(__file__)), "koema_routing.json")
with open(_ROUTING, encoding="utf-8") as _rf:
    _RC = json.load(_rf)
TRAILS = _RC["trails"]
# Entidades (tupi/folclore) -- camada de IDENTIDADE. A chave segue I-NUMERO..V-EVOLUIR
# porque renomear quebraria as tags das 2919 notas e o graph.json do Obsidian.
ENTITIES = _RC.get("entities", {})

def ent_nome(b):
    return (ENTITIES.get(b) or {}).get("nome", "")

# Keystone por ramo: o no que COMPROMETE (numero que sai, arquivo escrito, comportamento mudado).
# Condicao de saida do ramo -- sem ele eu nao terminei, so parei.
KEYSTONE = _RC["keystone"]

# MCP como AURA: porta pra fora, serve qualquer ramo, aresta de mao unica igual UTILITY.
# Nao viram no proprio (nunca sao invocados como skill) -- aparecem na lista de quem trabalha.
MCP_AURA = {
    "koema-matrix":   ["finance-data", "self-evolution", "agent-memory-context", "research-knowledge"],
    "koema-memory":   ["agent-memory-context", "self-evolution"],
    "open-design":    ["design-visual", "web-ui-craft"],
    "claude-in-chrome": ["research-knowledge", "web-ui-craft"],
    "blender-mcp":    ["games", "design-visual"],
    "Linear":         ["cc-authoring", "eng-quality"],
    "Slack":          ["slack", "comms-compression"],
    "Notion":         ["doc-deliverable", "agent-memory-context"],
    "Microsoft_365":  ["doc-deliverable", "finance-data"],
    "datarails-finance-os": ["finance-data"],
    "rea":            ["reversa-binario", "extracao-comportamento"],
}

# Utilitarias/substrato: entram nas familias mas com aresta de MAO UNICA (ver build()).
# Servem trabalho de QUALQUER dominio, entao ser membro-clique de uma familia so as
# subrepresenta e ao mesmo tempo as transforma em hub ruidoso. Fabio apontou 25-07.
UTILITY = {
    "polars", "duckdb-pipeline-patterns",          # substrato de dado
    "kaizen", "simplify-code",                      # metodo transversal
    "impeccable-playbook",                          # linter deterministico de UI
    "nutrient-document-processing", "defuddle",      # utilitario de documento/texto
    "safety-guard",                                 # guarda de operacao destrutiva
}

STOP = set("""a an the and or of for to in on with by using use uses used skill skills
code build built data file files project projects create creates make makes get set
tool tools help work works best practices practice patterns pattern guide generate
based new custom complete full support adds add your you this that from into via when
how what will can per etc their our implement implementation principles workflow
workflows system systems development quando usar como para uma como este esta
description name category when""".split())

TOKEN = re.compile(r"[a-z0-9]+")
HYPH = re.compile(r"\b[a-z0-9]+(?:-[a-z0-9]+)+\b")
FM_FIELD = re.compile(r"^(description|category)\s*:\s*[\"']?(.+?)[\"']?\s*$", re.M)

BLOCK_FIELD = re.compile(r"^(description|category)\s*:\s*[|>][-+]?\s*$", re.M)

def read_fm(txt):
    """Frontmatter raso + YAML BLOCK SCALAR (description: | / >).

    A versao antiga lia so uma linha, entao em 'description: |' capturava o proprio '|'
    e a skill ficava sem descricao pro grafo. Eram **689 de 7453** SKILL.md (9% do
    arsenal) -- explica orfaos, aresta fraca e rotulo de ramo errado em massa. Pior: eu
    cheguei a chamar molykit e moyu de "degeneradas, descricao de um caractere" e sugerir
    poda, quando o defeito era este parser. Fabio 25-07.
    """
    out = {}
    if not txt.startswith("---"):
        return out
    end = txt.find("\n---", 3)
    if end <= 0:
        return out
    head = txt[:end]
    for m in FM_FIELD.finditer(head):
        val = m.group(2).strip()
        if val not in ("|", ">", "|-", ">-", "|+", ">+"):
            out[m.group(1)] = val
    # bloco: consome as linhas indentadas que seguem o marcador
    lines = head.splitlines()
    for i, ln in enumerate(lines):
        mb = BLOCK_FIELD.match(ln)
        if not mb:
            continue
        buf = []
        for nxt in lines[i + 1:]:
            if nxt.strip() and not nxt[:1].isspace():
                break                      # proxima chave do frontmatter
            if nxt.strip():
                buf.append(nxt.strip())
        if buf:
            out[mb.group(1)] = " ".join(buf)
    return out

def load():
    """name -> {desc, category, body, src}"""
    skills = {}
    def take(path, src):
        name = os.path.basename(os.path.dirname(path))
        try:
            with open(path, encoding="utf-8", errors="ignore") as f:
                txt = f.read()
        except OSError:
            return
        fm = read_fm(txt)
        cur = skills.get(name)
        if cur is None or len(txt) > len(cur["body"]):
            # nested repo path: parent dir above the skill dir = category fallback
            parent = os.path.basename(os.path.dirname(os.path.dirname(path)))
            cat = fm.get("category") or (parent if parent not in ("skills",) else "")
            skills[name] = {"desc": fm.get("description", "")[:300],
                            "category": cat.lower(), "body": txt, "src": src}
    for root, src in ROOTS:
        if not os.path.isdir(root):
            print(f"  aviso: raiz do registro nao existe -> {root}")
            continue
        for path in glob.glob(os.path.join(root, "**", "SKILL.md"), recursive=True):
            low = path.lower()
            if any(x in low for x in EXCLUDE):
                continue
            take(path, src)
    # index leftovers: catalog rows with no body anywhere
    with open(TSV, encoding="utf-8", errors="ignore") as f:
        for line in f:
            p = line.rstrip("\n").split("\t")
            if len(p) >= 6 and p[0] == "skill":
                name, desc = p[1].strip(), p[4].strip()
                if name and name not in skills:
                    skills[name] = {"desc": desc, "category": "", "body": "", "src": "index"}
    # Windows FS is case-insensitive: merge names that differ only by case (keep richer body)
    by_low = {}
    for n in sorted(skills, key=lambda x: len(skills[x]["body"]), reverse=True):
        by_low.setdefault(n.lower(), n)
    return {keep: skills[keep] for keep in by_low.values()}

def build(skills):
    names = sorted(skills)
    known = set(names)

    # --- declared: body mentions another skill's name ---
    declared = defaultdict(set)
    for n in names:
        body = skills[n]["body"].lower()
        if not body:
            continue
        hits = set(HYPH.findall(body)) & known
        hits |= set(re.findall(r"skills/([a-z0-9_-]+)", body)) & known
        hits.discard(n)
        for h in hits:
            declared[n].add(h)
            declared[h].add(n)   # symmetric: chaining works both ways at lookup time

    # --- curated families ---
    # Familia normal = clique. UTILITY nao: e substrato/metodo que serve varias familias,
    # entao a aresta e de MAO UNICA -- o membro recebe a utilitaria, a utilitaria nao
    # carrega a familia de volta. Sem isso uma utilitaria em 5 familias viraria hub de
    # ~60 vizinhos e o hook (que emite curated sem corte) despejaria tudo. Fabio 25-07.
    curated = defaultdict(set)
    for fam, members in FAMILIES.items():
        ms = [m for m in members if m in known]
        for a in ms:
            for b in ms:
                if a == b:
                    continue
                if a in UTILITY and b not in UTILITY:
                    continue
                curated[a].add(b)

    # --- MCP como aura: mao unica, membro da familia recebe o MCP. O MCP nao vira no
    # proprio (nao e invocavel como skill), so aparece na lista de quem faz o trabalho.
    for mcp, fams in MCP_AURA.items():
        for fam in fams:
            for m in FAMILIES.get(fam, []):
                if m in known:
                    curated[m].add("mcp:" + mcp)

    # --- thematic: inverted-index Jaccard on name+desc+category tokens ---
    toks = {}
    for n in names:
        s = skills[n]
        base = f"{n} {s['desc']} {s['category']}"
        # descricao curta ("Use when using Rivet SDK.") deixa o no sem token discriminante
        # e ele vira ilha, mesmo com CORPO rico. Puxar o comeco do corpo usa a informacao
        # que ja existe em disco em vez de inventar aresta. Fabio 25-07 ("nenhum gap").
        if len(s["desc"]) < 120 and s["body"]:
            corpo = s["body"]
            if corpo.startswith("---"):
                _e = corpo.find("\n---", 3)
                corpo = corpo[_e + 4:] if _e > 0 else corpo
            base += " " + corpo[:600]
        t = set(TOKEN.findall(base.lower()))
        toks[n] = {x for x in t if len(x) > 2 and x not in STOP}
    posting = defaultdict(list)
    for n in names:
        for t in toks[n]:
            posting[t].append(n)
    inter = defaultdict(Counter)
    for t, ns in posting.items():
        if len(ns) > MAX_POSTING:
            continue
        for i, a in enumerate(ns):
            for b in ns[i+1:]:
                inter[a][b] += 1
                inter[b][a] += 1   # BUG 25-07: sem isto o grafo tematico fica DIRIGIDO.
                # 'ns' vem de names ordenado, entao so o par (a<b) era contado e cada skill
                # so via vizinhos DEPOIS dela no alfabeto. linear-claude-skill ficou orfao
                # com linear-automation a 0.47. 'declared' ja era simetrico de proposito.
    pref = {n: n.split("-", 1)[0] for n in names}
    thematic = defaultdict(set)
    for a in names:
        cand = []
        for b, c in inter[a].items():
            jac = c / (len(toks[a]) + len(toks[b]) - c)
            s = jac + (PREFIX_BONUS if pref[a] == pref[b] else 0.0)
            if s >= MIN_SCORE:
                cand.append((s, b))
        for s, b in sorted(cand, reverse=True)[:TOP_K]:
            thematic[a].add(b)
            thematic[b].add(a)
    # thematic must not duplicate stronger classes
    for n in names:
        thematic[n] -= declared[n] | curated[n]

    # --- fallback: quem ficaria ISOLADO ganha o melhor vizinho REAL, por baixo do corte.
    # Classe separada de proposito: e aresta fraca, nao curada nem tematica. Sem isso o no
    # existe no arsenal e nenhuma rota chega nele -- invisivel na pratica. Quem nao tem
    # NENHUM token aproveitavel nao recebe nada: e no degenerado (descricao vazia), e
    # problema de dado na origem, nao de grafo. Fabio 25-07 ("nenhum gap").
    fallback = defaultdict(set)
    degenerado = []
    for a in names:
        if declared[a] or curated[a] or thematic[a]:
            continue
        if not toks[a]:
            degenerado.append(a)
            continue
        best = (0.0, None)
        for b, c in inter[a].items():
            jac = c / (len(toks[a]) + len(toks[b]) - c)
            if jac > best[0]:
                best = (jac, b)
        if best[1]:
            fallback[a].add(best[1])
            fallback[best[1]].add(a)
        else:
            degenerado.append(a)
    if degenerado:
        print("  nos degenerados (sem token aproveitavel, nao linkaveis): %d -> %s"
              % (len(degenerado), ", ".join(sorted(degenerado)[:8])))
    return declared, curated, thematic, fallback

def fam_of(name):
    return [f for f, ms in FAMILIES.items() if name in ms]

# A cabeca de trilha TEM de ser semente do proprio ramo. Antes dependia de a skill estar
# por acaso numa familia daquele ramo -- e 'blueprint', cabeca de II, caiu em V-EVOLUIR
# porque mora na familia agent-harness. Gerar a familia da trilha resolve por construcao:
# qualquer trilha futura ja nasce semente do ramo certo.
for _b, _steps in TRAILS.items():
    FAMILIES["trilha-" + _b] = list(_steps)
    if _b in BRANCHES and ("trilha-" + _b) not in BRANCHES[_b]:
        BRANCHES[_b].append("trilha-" + _b)


def branch_of(name):
    """Ramos que o no serve, via as familias dele. Vazio = no fora da arvore."""
    fams = set(fam_of(name))
    return sorted(b for b, fs in BRANCHES.items() if fams & set(fs))

def safe(name):
    return re.sub(r"[^A-Za-z0-9._-]", "_", name)

def spread_branches(names, declared, curated, thematic, fallback=None):
    """Propaga o ramo pelas arestas. As familias curadas a mao sao SEMENTE (hops=0);
    o rotulo se espalha por declared+curated+thematic em BFS multi-origem. Sem isto a
    arvore cobria 93 de 2126 nos (4%) -- Fabio 25-07: 'ta faltando muita coisa ai'.
    hops = profundidade real na arvore. Sem rotulo = fora da arvore, nao alcancavel."""
    from collections import deque
    label, hops = {}, {}
    q = deque()
    for n in names:
        b = branch_of(n)
        if b:
            label[n], hops[n] = set(b), 0
            q.append(n)
    while q:
        n = q.popleft()
        nb = declared.get(n, set()) | curated.get(n, set()) | thematic.get(n, set())
        if fallback:
            nb = nb | fallback.get(n, set())
        for m in nb:
            if m not in label:                      # primeiro rotulo ganha (BFS = menor hop)
                label[m], hops[m] = set(label[n]), hops[n] + 1
                q.append(m)
            elif hops.get(m) == hops[n] + 1:        # empate de distancia acumula ramo
                label[m] |= label[n]
    return label, hops


def main():
    apply = "--apply" in sys.argv
    skills = load()
    declared, curated, thematic, fallback = build(skills)
    label, hops = spread_branches(sorted(skills), declared, curated, thematic, fallback)
    print(f"ramos: semente={sum(1 for n in hops if hops[n]==0)} "
          f"herdado={sum(1 for n in hops if hops[n]>0)} "
          f"fora={len(skills)-len(label)} | hop max={max(hops.values()) if hops else 0}")

    nd = sum(len(v) for v in declared.values()) // 2
    nc = sum(len(v) for v in curated.values()) // 2
    nt = sum(len(v) for v in thematic.values()) // 2
    bodies = sum(1 for s in skills.values() if s["body"])
    linked = sum(1 for n in skills if declared[n] or curated[n] or thematic[n] or fallback[n])
    print(f"{'APPLIED' if apply else 'DRY-RUN'}: {len(skills)} skills ({bodies} with real body), "
          f"{linked} linked | edges: declared={nd} curated={nc} thematic={nt}")

    if apply:
        os.makedirs(SKILLS_DIR, exist_ok=True)
        for old in glob.glob(os.path.join(SKILLS_DIR, "skill_*.md")):
            os.remove(old)
        adj = {}
        for n in sorted(skills):
            s = skills[n]
            adj[n] = {"category": s["category"],
                      "declared": sorted(declared[n]),
                      "curated": sorted(curated[n]),
                      "thematic": sorted(thematic[n]),
                      "fallback": sorted(fallback[n]),
                      "branch": sorted(label.get(n, [])), "utility": n in UTILITY,
                      "branch_src": ("semente" if hops.get(n) == 0
                                     else "herdado" if n in label else "fora"),
                      "hops": hops.get(n, -1),
                      "trail": [[b, i + 1] for b, ms in TRAILS.items() if n in ms
                                for i in [ms.index(n)]]}
            fams = fam_of(n)
            # tags = eixo de COR no graph view do Obsidian. branch/<ramo> permite grupo por
            # cor; hop/<n> permite ver a casca por profundidade; fora-da-arvore isola o furo.
            brs = sorted(label.get(n, []))
            tg = ["skill"] + [f"branch/{b}" for b in brs]
            tg += [f"entidade/{ent_nome(b)}" for b in brs if ent_nome(b)]
            tg.append(f"hop/{hops[n]}" if n in hops else "fora-da-arvore")
            if n in UTILITY:
                tg.append("aura")
            fmx = [f"---\ndate: {DATE}\ntags: [{', '.join(tg)}]"]
            if s["category"]:
                fmx.append(f"category: {s['category']}")
            if fams:
                fmx.append(f"family: [{', '.join(fams)}]")
            if brs:
                fmx.append(f"branch: [{', '.join(brs)}]")
                _ents = [ent_nome(b) for b in brs if ent_nome(b)]
                if _ents:
                    fmx.append(f"entidade: [{', '.join(_ents)}]")
            fmx.append(f"hops: {hops.get(n, -1)}")
            fmx.append(f"src: {s['src']}\n---\n")
            parts = ["\n".join(fmx), f"# skill: {n}\n\n{s['desc']}\n"]
            if declared[n]:
                parts.append("**Declara no corpo (encadeia)**: " +
                             " ".join(f"[[skill_{safe(d)}]]" for d in sorted(declared[n])) + "\n")
            if curated[n]:
                parts.append("**Família curada**: " +
                             " ".join(f"[[skill_{safe(d)}]]" for d in sorted(curated[n])) + "\n")
            if fallback[n]:
                parts.append("**Vizinho fraco (fallback, abaixo do corte)**: " +
                             " ".join(f"[[skill_{safe(d)}]]" for d in sorted(fallback[n])) + "\n")
            if thematic[n]:
                parts.append("**Tema próximo**: " +
                             " ".join(f"[[skill_{safe(d)}]]" for d in sorted(thematic[n])) + "\n")
            with open(os.path.join(SKILLS_DIR, f"skill_{safe(n)}.md"), "w", encoding="utf-8") as f:
                f.write("\n".join(parts))
        with open(os.path.join(HUB, "skills_codep.json"), "w", encoding="utf-8") as f:
            json.dump(adj, f, ensure_ascii=False)

        # --- notas-hub: dao GRUPO e ponto de entrada pro local graph do Obsidian.
        # Sem elas o graph view mostra 2126 pontos sem centro -- zoom sem hierarquia.
        for b, fams_of_b in BRANCHES.items():
            seeds = sorted({m for f in fams_of_b for m in FAMILIES.get(f, []) if m in skills})
            mass = sorted(n for n in skills if b in label.get(n, []))
            near = [n for n in mass if hops.get(n, 99) <= 2]
            _e = ENTITIES.get(b) or {}
            _nome = _e.get("nome", b)
            lines = [f"---\ndate: 2026-07-25\ntags: [ramo, branch/{b}, entidade/{_nome}]",
                     f"entidade: {_nome}", f"glosa: {_e.get('glosa','')}",
                     f"keystone: {KEYSTONE.get(b, '')}", f"nos: {len(mass)}",
                     f"semente: {len(seeds)}\n---\n", f"# {_nome} · ramo {b}\n",
                     f"**{_e.get('glosa','')}**\n" if _e.get("glosa") else "",
                     f"{_e.get('funcao','')}\n" if _e.get("funcao") else "",
                     f"> **Recusa:** {_e.get('recusa','')}\n" if _e.get("recusa") else "",
                     f"Keystone (condição de saída): **{KEYSTONE.get(b,'')}**. "
                     f"{len(mass)} nós no ramo, {len(seeds)} de semente curada.\n",
                     "## Famílias\n" + " ".join(f"[[_familia_{safe(f)}]]" for f in fams_of_b) + "\n",
                     "## Semente (curada à mão)\n" +
                     " ".join(f"[[skill_{safe(m)}]]" for m in seeds) + "\n",
                     f"## Vizinhança até 2 hops ({len(near)})\n" +
                     " ".join(f"[[skill_{safe(m)}]]" for m in near) + "\n"]
            with open(os.path.join(HUB, f"_ramo_{safe(b)}.md"), "w", encoding="utf-8") as f:
                f.write("\n".join(lines))
        for fam, members in FAMILIES.items():
            ms = [m for m in members if m in skills]
            brs = [b for b, fs in BRANCHES.items() if fam in fs]
            lines = [f"---\ndate: 2026-07-25\ntags: [familia, {' ,'.join('branch/'+b for b in brs) or 'sem-ramo'}]",
                     f"ramos: [{', '.join(brs)}]\nmembros: {len(ms)}\n---\n",
                     f"# Família {fam}\n",
                     "Ramos: " + (" ".join(f"[[_ramo_{safe(b)}]]" for b in brs) or "nenhum") + "\n",
                     "## Membros\n" + " ".join(f"[[skill_{safe(m)}]]" for m in ms) + "\n"]
            with open(os.path.join(HUB, f"_familia_{safe(fam)}.md"), "w", encoding="utf-8") as f:
                f.write("\n".join(lines))
        # --- _TRILHAS: a nota que eu leio ANTES de carregar qualquer skill.
        tl = [f"---\ndate: 2026-07-25\ntags: [index, trilha]\n---\n",
              "# As 5 trilhas — disciplina de carregamento\n",
              "De uma demanda entendida eu escolho **UMA** trilha e carrego **só o passo 1**. "
              "Passo 2 entra se o 1 não resolveu. Nunca o arsenal inteiro, nunca nenhuma.\n"]
        for b, steps in TRAILS.items():
            faltando = [s for s in steps if s not in skills]
            _e = ENTITIES.get(b) or {}
            tl.append(f"\n## {_e.get('nome', b)} · {b}\n")
            if _e.get("glosa"):
                tl.append(f"*{_e['glosa']}*\n")
            if _e.get("recusa"):
                tl.append(f"> **Recusa:** {_e['recusa']}\n")
            tl.append(f"Keystone: **{KEYSTONE.get(b,'')}** · ramo completo: [[_ramo_{safe(b)}]]\n")
            for i, s in enumerate(steps, 1):
                mark = "" if s in skills else "  ⚠️ NÃO EXISTE no arsenal"
                tl.append(f"{i}. [[skill_{safe(s)}]]{mark}")
            if faltando:
                tl.append(f"\n> ⚠️ passos sem skill em disco: {', '.join(faltando)}")
        with open(os.path.join(HUB, "_TRILHAS.md"), "w", encoding="utf-8") as f:
            f.write("\n".join(tl))
        _falta = {b: [s for s in ms if s not in skills] for b, ms in TRAILS.items()}
        _falta = {b: v for b, v in _falta.items() if v}
        if _falta:
            print("  AVISO trilha com passo inexistente:", _falta)

        # --- o furo, explícito e clicável: quem não recebeu ramo nenhum.
        fora = sorted(n for n in skills if n not in label)
        indeg = defaultdict(int)
        for n in skills:
            for m in declared[n] | curated[n] | thematic[n]:
                indeg[m] += 1
        solto = [n for n in fora if indeg[n] == 0]
        ilha = [n for n in fora if indeg[n] > 0]
        lines = [f"---\ndate: 2026-07-25\ntags: [fora-da-arvore, index]",
                 f"total: {len(fora)}\nsem_entrada: {len(solto)}\nem_ilha: {len(ilha)}\n---\n",
                 "# Fora da árvore\n",
                 f"{len(fora)} nós sem rótulo de ramo. A propagação partiu das famílias curadas "
                 f"e não chegou neles.\n",
                 f"## Sem grau de entrada ({len(solto)})\nNinguém aponta pra eles. Proposta de "
                 f"ligação por nó no artifact das órfãs.\n" +
                 " ".join(f"[[skill_{safe(m)}]]" for m in solto) + "\n",
                 f"## Em ilha desconectada ({len(ilha)})\nTêm aresta entre si, nenhum caminho até "
                 f"a espinha. Invisíveis à navegação do mesmo jeito que um nó solto.\n" +
                 " ".join(f"[[skill_{safe(m)}]]" for m in ilha) + "\n"]
        with open(os.path.join(HUB, "_fora_da_arvore.md"), "w", encoding="utf-8") as f:
            f.write("\n".join(lines))
        print(f"wrote {len(skills)} notes + {len(BRANCHES)} ramos + {len(FAMILIES)} familias "
              f"+ _fora_da_arvore ({len(solto)} soltos, {len(ilha)} em ilha) + skills_codep.json")

    deg = {n: len(declared[n]) for n in skills}
    top = sorted(((c, n) for n, c in deg.items() if c), reverse=True)[:8]
    print("mais declaradas:", [f"{n}({c})" for c, n in top])

if __name__ == "__main__":
    main()
