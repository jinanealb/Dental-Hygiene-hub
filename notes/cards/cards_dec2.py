# 20 flashcards per class that has started (as of Dec 2 2026). Writes card journal lines to stdout-file.
import json, sys, time

SETS = {}

def S(code, src, *cards):
    SETS.setdefault(code, []).extend((src, c) for c in cards)

# ---------------- DH110 Professionalism (LEC 1–3) ----------------
L1 = ('L1 · Intro to professionalism', 'From: DH 110 LEC 1 - Introduction to Professionalism')
L2 = ('L2 · The DH profession', 'From: DH 110 LEC 2 - The Dental Hygiene Profession')
L3 = ('L3 · History & legislation', 'From: DH 110 LEC 3 - History of Dental Hygiene')
S('DH110', L1,
  ('What is a profession?', 'A specialized field of work that needs extensive education, training and mastery of a complex body of knowledge.\nProfessionals have a high degree of autonomy, are regulated by professional bodies, and need a licence/registration to practise.', 10),
  ('Key characteristics of a profession?', 'Learned occupation · scientific, evidence-based knowledge · ongoing research · autonomy · self-regulated · advanced education · a professional organization that sets standards and a code of ethics · strong service orientation · recognized by society · promotes knowledge in its field.', 11),
  ('What is professionalism in healthcare?', 'The commitment to delivering safe, compassionate, high-quality care: putting the patient\'s well-being before personal interests, keeping strict ethical standards, and constantly improving clinical and interpersonal skills.', 13),
  ('The 3 pillars of professionalism? (one-phrase summary)', '"Be competent, honest and fair."\n1) Competence: safe, effective, high-quality care; keep upgrading knowledge, judgment and skill.\n2) Honesty: truthful statements, no lying/cheating/theft; protect privacy, mandatory reporting, accurate documentation.\n3) Fairness: no bias or discrimination; the employer\'s interests never come before the client\'s.', 25),
  ('Code of Ethics vs professional misconduct regulation?', 'Code of Ethics = IDEALS / goals to strive for (words like "commit", "advance").\nMisconduct regulation = the BARE MINIMUM, the law (words like "shall", "must"). Failing it → College discipline and legal liability.\nQuiz answer: "All of the above" (should not vs must not · goals vs bare minimum · ideals vs law).', 26),
  ('The 8 professional traits of the dental hygienist?', '1) Honesty & integrity\n2) Caring & compassion\n3) Reliability & responsibility\n4) Maturity & self-analysis\n5) Loyalty\n6) Interpersonal communication\n7) Tolerance of others\n8) Respect for self', 22),
  ('Trait "respect for self" and trait "tolerance of others": what do they mean?', 'Respect for self: look after your own physical and mental well-being so the client\'s needs stay the main focus.\nTolerance of others: treat every client without discrimination (race, age, sex, ethnicity, disability, money, personality, oral condition).', 23),
)
S('DH110', L2,
  ('The 4 P\'s of professionalism (Oxford)?', 'Prompt · Prepared · Professional · Polite', 2),
  ('What is dental hygiene?', 'The study of preventive oral health care, including managing behaviours to prevent oral disease and promote oral health. It integrates biological, psychological and social science with precise skills and current evidence.', 3),
  ('The 3 types of dental hygiene services?', '1) Preventive: promote and maintain oral health.\n2) Educational: encourage the client\'s oral health behaviours.\n3) Therapeutic: clinical treatment, e.g. debridement, to arrest disease.', 8),
  ('ADPIED: what does each letter stand for?', 'A – Assessment (collect data: histories, I/O & E/O exam, probing, risk assessments, radiographs)\nD – Dental hygiene Diagnosis\nP – Planning\nI – Implementation\nE – Evaluation\nD – Documentation', 9),
  ('What does a dental hygiene diagnosis identify? Any limit?', 'The client\'s unmet human needs, the probable cause / risk factor, and the signs and symptoms that support it.\nMust stay within the dental hygiene scope of practice.', 11),
  ('The 4 concepts of the dental hygiene paradigm?', '1) Client\n2) Health and oral health\n3) Environment\n4) Dental hygiene actions', 16),
  ('The 7 roles of a dental hygienist?', 'Clinician · Educator · Administrator · Researcher · Public health · Corporate · Entrepreneur', 18),
  ('Inter-professional vs intra-professional collaboration?', 'Inter = between DIFFERENT professions (e.g. RDH + physician or dietitian).\nIntra = within the SAME profession (e.g. RDH + RDH).', 28),
  ('To whom is a dental hygienist PRIMARILY accountable?', 'The clients (not the dentist/employer, not co-workers). Example: the failed spore test scenario.', 30),
)
S('DH110', L3,
  ('Who was Dr. Alfred Fones, and who was Irene Newman?', 'Fones: dentist, "Father of Dental Hygiene". In 1906 he trained his cousin Irene Newman to do prophylaxis; opened the Fones School of Dental Hygiene in 1913 (Bridgeport, Connecticut).\nNewman: the first dental hygienist; first LICENSED dental hygienist in 1917.', 3),
  ('Ontario dental hygiene milestones: 1947, 1951, 1953, 1994?', '1947: Ontario is the first province to legally recognize dental hygiene.\n1951: U of T opens Canada\'s first DH program; Dorothy Fee Martin = first RDH in Ontario.\n1953: first U of T class graduates (registered with the RCDSO).\n1994: dental hygienists become self-regulated (CDHO).', 6),
  ('What is the CDHO, who does it protect, and what is it NOT?', 'College of Dental Hygienists of Ontario = the regulatory body for RDHs in Ontario. Mission: regulate DH in the interest of the PUBLIC\'s health and safety.\nIt is NOT a school and NOT an association that advocates for hygienists.\nIt protects the public by: entry requirements, public register, standards, Quality Assurance Program, complaints & discipline.', 7),
  ('Self-initiation and prescribing: 1993, 2007, 2017, 2023?', '1993 (Dental Hygiene Act): scaling only on the "order" of a dentist.\n2007: RDHs could become self-initiating (after 2 years licensed, or mentorship).\n2017: authority to prescribe, dispense and sell chlorhexidine and fluoride (needs the CDHO drugs exam).\n2023: self-initiation no longer required.', 12),
)

# ---------------- DH133 Dental Anatomy (Module 1) ----------------
M1 = ('Module 1 · Dentitions & numbering', 'From: DH133 The Dentition / Numbering Systems + Teeth Numbering Answers')
S('DH133', M1,
  ('How many teeth in the primary vs permanent dentition? Which tooth types does each have?', 'Primary: 20 → incisors, canines, molars (NO premolars).\nPermanent: 32 → 8 incisors, 4 canines, 8 premolars, 12 molars.', 10),
  ('Succedaneous vs nonsuccedaneous permanent teeth?', 'Succedaneous: replace a primary tooth → permanent incisors, canines and premolars (20 teeth; premolars replace primary molars).\nNonsuccedaneous: permanent molars (no primary tooth before them).', 10),
  ('Function of incisors and canines (and why)?', 'Incisors: biting and cutting food (triangular proximal form).\nCanines: piercing and tearing food (tapered shape, prominent cusp).', 16),
  ('Function of premolars and molars?', 'Premolars (permanent only): help molars grind (broad occlusal surface, cusps) and help canines pierce/tear.\nMolars: grinding/chewing; largest, strongest crowns with the widest occlusal surfaces.', 17),
  ('Occlusal plane vs midsagittal plane?', 'Occlusal plane: imaginary curved plane formed by the incisal edges of the anteriors and the occlusal surfaces of the posteriors; separates maxilla and mandible.\nMidsagittal plane: divides the skull into left and right halves.', 21),
  ('Quadrants vs sextants?', 'Quadrants: 4 (max right, max left, mand left, mand right), split by the midline.\nSextants: 6 (each arch = right posterior, anterior canine-to-canine, left posterior).', 27),
  ('The 3 tooth numbering systems, and which one Oxford mainly uses?', 'FDI (Fédération Dentaire Internationale / World Dental Federation; like the ISO system) ← used at Oxford.\nUniversal (USA).\nPalmer notation.', 35),
  ('Universal system: how are permanent and primary teeth coded?', 'Permanent: 1–32, clockwise from the maxillary RIGHT third molar (#1) → max left third molar (#16) → mand left third molar (#17) → mand right third molar (#32).\nPrimary: letters A–T, same direction (A = max right 2nd molar, J = max left 2nd molar, K = mand left 2nd molar, T = mand right 2nd molar).', 39),
  ('FDI system: what do the two digits mean?', '1st digit = quadrant. Permanent: 1 max right, 2 max left, 3 mand left, 4 mand right. Primary: 5, 6, 7, 8 (same order).\n2nd digit = tooth, counted from the midline: 1–8 permanent, 1–5 primary.\nSay each digit: "one-one", not "eleven".', 45),
  ('Palmer notation: how does it work?', 'A right-angle bracket shows the quadrant (the corner points to the midline); inside it, the tooth number from the midline: 1–8 permanent, letters A–E primary.', 45),
  ('Permanent maxillary right central incisor in Universal / FDI?', 'Universal 8 · FDI 11', 45),
  ('Permanent maxillary left central incisor in Universal / FDI?', 'Universal 9 · FDI 21', 45),
  ('Permanent mandibular left first molar in Universal / FDI?', 'Universal 19 · FDI 36', 45),
  ('Permanent mandibular right first molar in Universal / FDI?', 'Universal 30 · FDI 46', 45),
  ('Universal 3 and Universal 14 in FDI?', '#3 = permanent maxillary right first molar = FDI 16.\n#14 = permanent maxillary left first molar = FDI 26.', 45),
  ('Universal 27 and Universal 22 in FDI?', '#27 = permanent mandibular right canine = FDI 43.\n#22 = permanent mandibular left canine = FDI 33.', 45),
  ('FDI 44 and FDI 25: which teeth? (and Universal #)', 'FDI 44 = permanent mandibular right first premolar = Universal 28.\nFDI 25 = permanent maxillary left second premolar = Universal 13.', 1),
  ('Primary teeth: Universal A, E, K, T in FDI?', 'A = primary max right 2nd molar = FDI 55.\nE = primary max right central incisor = FDI 51.\nK = primary mand left 2nd molar = FDI 75.\nT = primary mand right 2nd molar = FDI 85.', 45),
  ('Naming surfaces: order rules for combined terms (e.g. a cavity on the mesial + occlusal)?', 'Mesial/distal come FIRST · facial (labial/buccal) and lingual next · incisal/occlusal LAST.\nDrop the "-al" of the first term and add "o": mesial + occlusal → mesio-occlusal (MO).\nHyphen when two vowels meet: disto-occlusal. Three surfaces: mesio-occluso-distal (MOD).', 48),
  ('Abbreviation for a filling covering ALL surfaces of an anterior vs a posterior tooth?', 'Anterior: MIDBL (mesial, incisal, distal, buccal/labial, lingual).\nPosterior: MODBL (mesial, occlusal, distal, buccal, lingual).', 48),
)

# ---------------- DH150 Theory I (L5–L6 + extras; none repeat the 50 Quiz 1 cards) ----------------
P5 = ('L5 · Periodontal probe', 'From: DH 150 L5 - Periodontal Probe')
P6 = ('L6 · Explorers', 'From: DH 150 - L6 - Explorer')
S('DH150', P5,
  ('8 uses of the periodontal probe?', 'Measure sulcus/pocket depths · measure clinical attachment level · width of attached gingiva · check for bleeding · size of oral lesions · furcation invasion · gingival recession · distance between teeth.', 4),
  ('Probe design: tip, cross-section, and a caution with the thin UNC 15 tip?', 'Slender, often tapered; blunt/rounded tip; cross-section round, oval or triangular; mm markings engraved or colour-coded.\nThin UNC 15 tip: easy access to shallow or fibrotic pockets, but too much pressure can push it through the junctional epithelium.', 6),
  ('Define: free gingiva and gingival sulcus.', 'Free gingiva: the unattached gingiva around the neck of the tooth ("turtleneck").\nGingival sulcus: the space between the free gingiva and the tooth; the probe goes in here.', 22),
  ('Define: interdental gingiva and attached gingiva.', 'Interdental gingiva: fills the space between two teeth apical to the contact (facial + lingual papilla).\nAttached gingiva: tightly connected to the cementum and to the connective tissue over the alveolar bone.', 24),
  ('What is a periodontal pocket, and where does the probe tip touch in health vs in a pocket?', 'Pocket = a sulcus deepened by disease (probing depth > 3 mm).\nHealth: tip touches the tooth near the CEJ.\nPocket: tip touches the ROOT somewhere below the CEJ.', 25),
  ('How do you round probing readings?', 'Record to the nearest whole mm; half measurements are rounded UP (4.5 → 5).', 27),
  ('Horizontal vs vertical tooth mobility?', 'Horizontal: tooth moves facial ↔ lingual (use the adjacent tooth as a reference).\nVertical: tooth moves up and down in the socket.\nMost likely cause: periodontal disease (bone + soft-tissue loss).', 28),
  ('Mobility rating: Class I, II, III?', 'Class I: up to 1 mm horizontal.\nClass II: more than 1 mm but less than 2 mm horizontal.\nClass III: more than 2 mm horizontal, OR vertical ("bouncing in the socket").', 29),
  ('Furcation involvement: what is it and how is it detected?', 'Periodontal infection invading the bone between the roots of a multi-rooted tooth. Often signals the need for periodontal surgery.\nDetected with a blunt-ended, CURVED furcation probe.', 31),
  ('Bleeding on probing: what does it mean?', 'Bleeding from the ulcerated soft-tissue wall of the pocket. Can be immediate or delayed.\nToo much force can also cause bleeding → keep to 10–20 g.', 33),
  ('What makes probing readings inaccurate?', 'Probe design · pressure used · tooth contour · shape of the periodontal defect · degree of inflammation (and loss of collagen fibres).', 37),
  ('Probing the distal of maxillary molars: problem and fix?', 'The mandible gets in the way.\nFix: move the instrument handle to the side of the client\'s face.', 59),
  ('Probing sequence on a tooth (posterior, facial aspect)?', '1) Insert at the DISTOFACIAL line angle, side of the probe on the tooth.\n2) Walk toward the distal until you touch the contact; tilt under it, read.\n3) Reinsert at the distofacial line angle.\n4) Walk across the facial onto the mesial; tilt under the mesial contact, read.\nAnteriors: same idea.', 71),
)
S('DH150', P6,
  ('Explorer diameter and length: which for what?', 'Heavier/wider (or medium): caries and restoration margins.\nFine diameter: subgingival calculus on roots (best tactile sensitivity).\nLong bent tip: deep pockets. Short: shallow sulci, CEJ, under contacts.', 11),
  ('Disadvantages of pigtail/cowhorn and Orban explorers? And the 11/12?', 'Pigtail/cowhorn: curved lower shank stretches tissue away from the root; only to the cervical third of the root.\nOrban: straight shank → hard on line angles and proximal surfaces of posteriors.\n11/12: none, works everywhere.', 18),
  ('Exploring proximal surfaces: the rules?', 'Vertical strokes on mesial/distal (oblique on facial/lingual).\nLead with the tip; do NOT "back" into the proximal surface.\nStrokes must reach under the contact area.', 47),
  ('5 causes of undetected calculus?', 'Wrong explorer for the job · death grip · middle finger off the shank (fewer vibrations felt) · middle finger pressing on the shank · strokes too far apart (not overlapping).', 59),
  ('Supragingival vs subgingival calculus: location, colour, typical sites?', 'Supra: above the margin, seen (dry with air → rough, chalky); white/beige, can stain; lingual of mandibular anteriors, facial of maxillary molars, crowded teeth.\nSub: below the margin, felt; brown/black, often flattened; heaviest on mesial and distal surfaces.', 55),
  ('Caries detection with the explorer: general rules?', 'Don\'t explore an obvious lesion you can see.\nDon\'t use the same explorer for calculus and caries (a damaged tip loses tactile feel; e.g. pigtail vs 11/12).\nUse LIGHT pressure with the point; never force it into the tooth.', 64),
  ('What do pit & fissure caries, root caries and recurrent decay feel like with an explorer?', 'Pit & fissure: point straight in, trace the fissure; decay → the tip "catches".\nRoot caries: tip dips in and out; feels rough or leathery.\nRecurrent decay: trace the restoration margin (check for overhangs too).', 65),
)

# ---------------- EN101 College English (week 1: course topics) ----------------
E = ('Week 1 · APA, summaries, grammar', 'From: EN101 course outline topics + APA 7 (Purdue OWL). No class slides on Canvas yet.')
S('EN101', E,
  ('APA 7 in-text citation: paraphrase vs direct quote?', 'Paraphrase: (Smith, 2020) or Smith (2020).\nDirect quote: add the page → (Smith, 2020, p. 15).', 0),
  ('APA 7 in-text: 2 authors vs 3 or more authors?', '2 authors: (Smith & Lee, 2020) · narrative: Smith and Lee (2020).\n3+ authors: first author + "et al." from the FIRST citation: (Smith et al., 2020).', 0),
  ('APA 7: no author? no date?', 'No author: use the title (first few words) in place of the author.\nNo date: (Smith, n.d.).', 0),
  ('APA 7 journal article reference: the order of the parts?', 'Author, A. A., & Author, B. B. (Year). Title of the article in sentence case. Journal Name in Title Case, volume(issue), pages. https://doi.org/xxxx\n(Journal name and volume in italics.)', 0),
  ('APA 7 reference list: title and format?', 'Titled "References" (bold, centred) on a new page.\nAlphabetical by first author\'s surname · hanging indent (0.5") · double-spaced.', 0),
  ('APA 7 student paper basics?', 'Title page · 1" margins · double-spaced · page numbers top right · readable font (e.g. 12-pt Times New Roman or 11-pt Calibri/Arial).', 0),
  ('What is a summary?', 'A shorter version of a text in YOUR OWN words, giving only the main ideas. Third person, no personal opinion, no new information. (In this course: cut an 800–1000-word article to about a third.)', 0),
  ('What goes in the first sentence of a summary?', 'The author, the title, and the main idea (thesis) of the original.', 0),
  ('What do you leave OUT of a summary?', 'Your opinions · minor details and examples · long quotes · repetition.', 0),
  ('Quote vs paraphrase vs summary?', 'Quote: exact words, in quotation marks, cited (with page).\nParaphrase: one passage in your own words, about the same length, cited.\nSummary: main ideas only, much shorter, cited.', 0),
  ('What is a sentence fragment? Fix: "Because the client was nervous."', 'An incomplete sentence: missing a subject or verb, or a dependent clause on its own.\nFix: "Because the client was nervous, I explained each step."', 0),
  ('Run-on (fused) sentence vs comma splice? 3 ways to fix them.', 'Run-on: two complete sentences joined with no punctuation. Comma splice: joined with only a comma.\nFixes: a period · a semicolon · a comma + coordinating conjunction (for, and, nor, but, or, yet, so).', 0),
  ('Subject–verb agreement: "Each of the students (is/are) ready."', '"is": the subject is "Each" (singular); ignore "of the students". Same with everyone, nobody, either, neither.', 0),
  ('What is a dangling modifier? Fix: "Walking into the clinic, the light was too bright."', 'A descriptive phrase with no clear word to describe (the light wasn\'t walking).\nFix: "Walking into the clinic, I found the light too bright."', 0),
  ('What is a misplaced modifier? Example.', 'A modifier placed next to the wrong word, so the meaning changes.\n"She almost flossed all her teeth" (she nearly did it) vs "She flossed almost all her teeth".', 0),
  ('What is parallelism? Fix: "The hygienist likes probing, scaling, and to polish."', 'Items in a list or comparison use the same grammatical form.\nFix: "probing, scaling, and polishing".', 0),
  ('What is a thesis statement?', 'One or two sentences (usually at the end of the introduction) stating the essay\'s main point/argument, which every body paragraph supports.', 0),
  ('The main rhetorical modes (ways of organizing writing)?', 'Narration · description · illustration/example · process · cause and effect · comparison and contrast · definition · classification · argument/persuasion.', 0),
  ('How do you avoid plagiarism?', 'Cite every source you quote, paraphrase or summarize (in-text + reference list) · use quotation marks for exact words · paraphrase fully in your own words · keep track of your sources while taking notes.', 0),
  ('Its vs it\'s · their / there / they\'re?', 'It\'s = it is. Its = belonging to it ("The probe and its markings").\nTheir = belonging to them · there = a place · they\'re = they are.', 0),
)

# ---------------- GE120 Psychology (L1 Communication & cross-cultural practice) ----------------
G = ('L1 · Communication & culture', 'From: GE120 L1 - Communication & Cross Cultural Practice')
S('GE120', G,
  ('Verbal communication: its 3 elements? Nonverbal: its 5 forms?', 'Verbal: vocabulary (words) · intonation · clarity.\nNonverbal: facial expression · eye behaviour · gestures · posture and gait · touch.', 7),
  ('List the therapeutic communication techniques.', 'Silence · attentive listening · humour · conveying acceptance · related questions · paraphrasing · clarifying · focusing · summarizing · stating observations · offering information.', 8),
  ('Why use silence? And what humour should you avoid?', 'Silence: lets the client process, shows empathy and undivided attention; you\'re not forming a reply while they talk.\nAvoid jokes about culture, religion, politics, race, appearance, age, education, dark humour.', 9),
  ('Open vs closed questions? Example of each.', 'Open: invites discussion → "Tell me what your oral hygiene routine is like."\nClosed: yes/no, ends discussion → "Do you use floss?" (but useful to pinpoint a problem: "Do you have pain when you eat?")', 9),
  ('Paraphrasing vs clarifying vs focusing vs summarizing?', 'Paraphrasing: put what was said in your own words to check you got it.\nClarifying: make sure you have all relevant points.\nFocusing: narrow to one issue / the root problem.\nSummarizing: pull the main points together and TRANSITION to the next topic.', 10),
  ('Active listening: eye contact, body, posture, distance, distractions?', 'Eyes on the speaker\'s face · shoulders and legs facing the speaker · slight forward lean, arms relaxed · 3–4 feet away (respect personal space when not intraoral) · no pen tapping, clock watching; close the door.', 12),
  ('Non-therapeutic communication: what inhibits communication?', 'Giving your opinion · false reassurance · being defensive · showing approval/disapproval · asking "why" · changing the subject inappropriately.', 13),
  ('Why avoid asking "why", and how do you replace false reassurance like "It won\'t hurt"?', '"Why" sounds judgmental: the client feels defensive/ashamed and may not open up later.\nInstead of "It won\'t hurt": "It might feel uncomfortable, but you can stop me at any time." (false reassurance breaks trust)', 13),
  ('Preschool children: how do you communicate?', 'They learn through play → personify equipment: saliva ejector = "Mr. Thirsty", light = "Mr. Sun".\nTell them what you\'ll do → show the instruments → start, introducing instruments one at a time (START WITH THE MIRROR).', 18),
  ('Ages 6–12: the guidance–cooperation model (6 steps)?', '1) Tell the ground rules before and during treatment\n2) Praise all cooperative behaviour\n3) Keep your cool\n4) Use voice control\n5) Let the child play a role\n6) Don\'t try to TALK the child into cooperating', 19),
  ('Adolescents (13–16): what helps communication and education?', 'They may be ambivalent toward adults, need responsibility, identify with peers/role models. Be attentive and give them time to talk.\nEducation tied to APPEARANCE works best.', 20),
  ('How does talking with clients differ from talking with friends?', 'Clients: professional language and tone, firm boundaries, professional opinions only, respect physical space. Treat family/friends as if you weren\'t related.\nThe RDH–client relationship rests on trust, respect and confidence; the RDH must avoid blurring boundaries.', 23),
  ('Humanism vs holism? Race vs ethnicity?', 'Humanism: treat others as you\'d like to be treated.\nHolism: treat the client as a WHOLE (DH care helps mental and physical health too).\nRace: genetics/inherited physical traits. Ethnicity: cultural background.', 31),
  ('Stereotyping vs ethnocentrism?', 'Stereotyping: over-generalizing, assuming a trait applies to everyone in a culture (e.g. dental myths).\nEthnocentrism: seeing your own culture as the gold standard and judging others by it.', 33),
  ('Culture vs subculture?', 'Culture: behaviours/social traits of a group passed down generations (language, art, religion, laws, norms), e.g. Japanese.\nSubculture: a group within it with different interests/goals (occupation, age, dress…), e.g. gaming or hip-hop culture.', 35),
  ('What is health literacy?', 'How well a person can obtain, process, understand and communicate basic health information and services to make appropriate health decisions. Influenced by education, age, experience.', 39),
  ('Language barrier: who should interpret, and why NOT a family member or friend?', 'A medical interpreter with NO relationship to the client.\nFamily/friends: bias, may hide information (embarrassment), privacy concerns, inaccurate translation, may decide for the client, rush care, client may not disclose everything.', 40),
  ('Collectivist vs individualistic decision-making? What can you simply ask?', 'Collectivist: the group/family is the basic unit; decisions are shared.\nIndividualistic: the person feels empowered by informed consent.\nAsk: "Is there someone you would like to contact before you make a decision?"', 46),
  ('The L.E.A.R.N. model?', 'Listen to the client\'s perspective · Explain your perspective · Acknowledge differences and similarities · Recommend a treatment plan · Negotiate a mutually agreed plan.', 47),
  ('The E.T.H.N.I.C. model?', 'Explanation (how do you explain your illness?) · Treatment (what have you tried?) · Healers (alternative healers?) · Negotiate (acceptable options) · Intervention (agree on one) · Collaboration (client, family, other practitioners/healers).', 48),
)

# ---------------- HS120 Microbiology (Days 1–2: basic bacteriology) ----------------
B = ('Days 1–2 · Basic bacteriology', 'From: Microbiology - Lecture 1-2 (Basic Bacteriology), your PDF in Notes')
S('HS120', B,
  ('The 5 major groups of microorganisms?', 'Algae · viruses · protozoa · bacteria · fungi.\n(Algae and protozoa = protists; viruses are often not counted as true microorganisms.)', 3),
  ('Prokaryotes vs eukaryotes: the 8 points of difference?', 'Genetic material · extrachromosomal elements · introns · reproduction · organelles · cell wall · cell membrane · ribosomes.\nBacteria (prokaryotes): one circular chromosome, no nucleus, plasmids, no introns, binary fission, no membrane-bound organelles, peptidoglycan wall, no sterols in the membrane, 70S ribosomes (eukaryotes 80S).', 4),
  ('The 3 bacterial shapes, and how they can be arranged?', 'Cocci (spheres) · bacilli (rods) · spirochetes (spirals). Some are pleomorphic (variable shape).\nArranged singly, in pairs, chains or clusters.', 5),
  ('Gram-positive vs gram-negative cell wall? Which resists penicillin more?', 'Gram +: thick peptidoglycan (stains purple).\nGram −: thin peptidoglycan + outer membrane with lipopolysaccharide (LPS), lipoprotein, phospholipid (stains pink).\nGram-negatives are MORE resistant to penicillin.', 5),
  ('Flagella: made of? The 3 arrangements? What do spirochetes have instead?', 'Made of flagellin; used for movement.\nMonotrichous (one) · lophotrichous (tuft at one end) · peritrichous (all around).\nSpirochetes: axial filaments.', 6),
  ('Pili (fimbriae): made of, and 2 jobs?', 'Made of pilin.\n1) Help bacteria stick to host cells.\n2) Gene transfer (conjugation).', 6),
  ('Glycocalyx vs capsule?', 'Glycocalyx: polysaccharide layer for attachment (e.g. Streptococcus mutans on teeth).\nCapsule: more complex; adhesion, resisting phagocytosis, lab identification, vaccine production.', 6),
  ('What is LPS and why does it matter?', 'Lipopolysaccharide, in the outer membrane of GRAM-NEGATIVE bacteria. Toxic and antigenic: endotoxin + O antigen.', 7),
  ('The 4 types of bacteria with defective cell walls?', '1) Mycoplasmas (a cause of pneumonia)\n2) L-forms (made in the lab or in penicillin-treated patients)\n3) Spheroplasts (gram −)\n4) Protoplasts (gram +)\nSpheroplasts and protoplasts are fragile, unstable, can\'t replicate.', 7),
  ('Bacterial cell membrane: structure and 5 roles? What are mesosomes?', 'Phospholipid bilayer with proteins, NO sterols (except mycoplasmas).\nRoles: selective diffusion · aerobic respiration · making cell wall precursors · secreting enzymes and toxins · holding receptors.\nMesosomes: membrane infoldings important in cell division.', 8),
  ('Bacterial spores: why formed, which genera, where in the cell?', 'Formed when conditions are unfavourable (DNA, cytoplasm, membrane, peptidoglycan, little water, thick coat) → very resistant.\nMain genera: Bacillus and Clostridium.\nPosition: central, terminal or subterminal.\n(This is why sterilizers are tested with spores.)', 9),
  ('Phenotypic vs genotypic taxonomy?', 'Phenotypic: based on morphology, antigens, physiology, biochemical reactions, staining.\nGenotypic: based on DNA homology.', 10),
  ('Autotrophs vs heterotrophs?', 'Autotrophs: use CO2 as their carbon source.\nHeterotrophs: use organic carbon (most pathogens).', 11),
  ('How do bacteria reproduce? What is the growth formula?', 'Binary fission (one cell splits into two).\nB_T = B_0 × 2^n (final number = starting number × 2 to the power of the number of generations).', 12),
  ('The 4 phases of the bacterial growth curve?', '1) Lag: adapting, little division.\n2) Log (exponential): fastest growth.\n3) Stationary: growth = death (nutrients run out, waste builds up).\n4) Decline (death).', 12),
  ('Bacteria by temperature and pH?', 'Temperature: psychrophiles (cold) · mesophiles (moderate, body temp; most pathogens) · thermophiles (hot).\npH: neutrophiles · acidophiles.', 13),
  ('Bacteria by oxygen needs (5 groups)?', 'Obligate aerobes (need O2) · strict anaerobes (O2 inhibits them) · facultative anaerobes (with or without O2) · microaerophiles (low O2) · capnophiles (need extra CO2).', 13),
  ('The bacterial chromosome and how it replicates?', 'Single circular DNA, partly attached to the membrane; bacteria are haploid.\nReplication starts at oriC; two forks move in opposite directions; semiconservative (each new DNA = 1 old + 1 new strand); key enzyme = DNA polymerase.', 14),
  ('Gene, codon, mutation (2 types)?', 'Gene: DNA segment coding for a protein.\nCodon: 3 nucleotides coding for one amino acid.\nMutation: permanent change in the DNA sequence → substitution, or frameshift (insertion or deletion).', 15),
  ('The 4 ways bacteria transfer genes? What are plasmids and transposons?', 'Conjugation (F plasmid, via pilus) · transduction (bacteriophage) · transformation (taking up free DNA) · transposition (transposons).\nPlasmids: extra circular DNA that replicates on its own; R plasmids carry antibiotic resistance.\nTransposons: "jumping genes"; can spread drug resistance or toxin genes.', 16),
)

# ---------------- HS121 Infection Control (Module 1a) ----------------
I = ('1a · Intro to IPAC', 'From: IPAC Policies and Procedures 2026 (HS121 Module 1a) + CDHO IPAC Guidelines')
S('HS121', I,
  ('Infection control: definition and goal?', 'A comprehensive, systematic program to prevent the transmission of infectious agents. Goal: create and maintain a safe environment.', 2),
  ('Routine practices: what are they and what do they apply to?', 'Infection-control precautions used for EVERY client, regardless of infectious status or health history (assume everyone is potentially infectious).\nApply to blood and all moist body substances (incl. saliva), non-intact skin, and mucous membranes.', 12),
  ('Standard of care?', 'The level of care a reasonably prudent practitioner would give; the MINIMUM acceptable level in all aspects of client care.', 4),
  ('The 4 routes of disease transmission?', 'Direct contact (hands) · indirect contact (an object) · droplet (coughing, sneezing) · inhalation (aerosols).', 5),
  ('The chain of transmission (6 links)? How do you stop infection?', 'Infectious agent (enough virulence and numbers) → reservoir → portal of exit → mode of transmission → portal of entry → susceptible host.\nRemove ANY one link and the chain is broken.', 6),
  ('The CDC\'s 4 principles of infection control?', '1) Take action to stay healthy\n2) Avoid contact with blood and other infectious body substances\n3) Make client care items safe to use\n4) Limit the spread of blood and other infectious body substances', 8),
  ('Recommended immunizations for dental hygienists?', 'Hepatitis B · influenza · MMR · varicella · tetanus/diphtheria/pertussis · meningococcal · COVID-19.', 10),
  ('Transmission-based precautions: what are they and the 3 types?', 'Extra measures ON TOP OF routine practices for certain diseases, based on how they spread: contact · droplet · airborne (+ special rules for active TB and COVID-19 aerosol-generating procedures).', 13),
  ('Why does the health history matter for infection control?', 'Shows overall health, guides care and referral decisions, and identifies people who need extra precautions.', 14),
  ('Clinic attire rules at Oxford (jewellery, hair, nails, shoes)?', 'No jewellery (plain watch OK) · hair tied up off the neck (black, dark blue or white ties) · no acrylic/gel/shellac or polish, nails short and clean · white shoes + white socks covering the ankles, no logos · blue scrubs, lab coat for client care · name tag · safety glasses with side shields · no gum, no strong perfume.', 16),
  ('Cross-contamination: definition, 2 types?', 'Transfer of oral fluids and debris from a client to surfaces, equipment, materials or another person.\nDirect and indirect.', 24),
  ('Housekeeping surfaces vs clinical contact surfaces (CDC)?', 'Housekeeping: switches, knobs, brackets → place barriers.\nClinical contact: touched during care: dental & operator chair touch areas, imaging equipment, client education mirror.', 25),
  ('How do you disinfect a hard surface with wipes?', 'Wipe–discard–wipe ("moisten–wipe–moisten"): wear PPE → wet the surface → wipe vigorously to remove debris, discard → re-wet with a new wipe and leave it WET for the full contact time (≈1 min or per the MIFU) → wipe dry.\nWeekly: wash with soapy water to remove residue.', 28),
  ('Critical vs semi-critical vs non-critical items: how is each processed?', 'Critical (penetrate soft tissue/bone): clean + sterilize.\nSemi-critical (touch mucous membranes/non-intact skin): clean + sterilize.\nNon-critical (touch intact skin only): clean + low-level disinfection.', 30),
  ('Leaving the operatory: how are instruments pre-cleaned?', 'Inspect each one; dip the working ends in 3% hydrogen peroxide and wipe to remove organic and inorganic material.', 30),
  ('Something drops on the floor during an appointment. What do you do?', 'Leave it; push it away from your area and pick it up at the END of the appointment. Get a replacement from the dispensary if needed.\nPicking it up without proper aseptic technique = UNSAFE grade.', 32),
  ('Waterlines: how long do you purge them?', '2 minutes at the start of the day; 30 seconds between clients (incl. handpiece, air-water syringe, ultrasonic line); then disinfect the hoses.', 34),
  ('Sterilization: definition, and the 3 levels of sterility assurance?', 'Destruction of ALL living organisms, including resistant bacterial spores.\n1) Chemical indicators (colour change on pouches/tape)\n2) Multiparameter indicators (integrators)\n3) Biological indicators (spore tests)', 40),
  ('Hand hygiene: why, and alcohol rub vs soap and water?', 'The single most important measure to prevent transmission.\nAlcohol-based hand rub (70–90% alcohol): preferred when hands are NOT visibly soiled.\nSoap and water: when hands are visibly soiled.', 0),
  ('Occupational exposure: definition, and the 3 levels of prevention?', 'Percutaneous injury, or contact of mucous membrane / non-intact skin, with blood, saliva, tissue or other potentially infectious fluids.\nPrimary: prevent the injury · Secondary: contain it · Tertiary: return to function.\nNever recap needles by hand → one-handed scoop.', 42),
)

# ---------------- SR134 Statistics & Research (Days 1–2 = Lecture 1) ----------------
R1 = ('Lecture 1 · Parts of a research article', 'From: Statistics and Research - Lecture 1 (Introduction to Research)')
R2 = ('Lecture 1 · Research ethics', 'From: Statistics and Research - Lecture 1 (Introduction to Research)')
S('SR134', R1,
  ('The components (headings) of a research article, in order?', '1) Title\n2) Abstract (may have keywords)\n3) Introduction\n4) Materials and methods\n5) Results (findings)\n6) Discussion\n7) Conclusion\n8) Acknowledgment (and/or authors\' contributions)\n9) References', 0),
  ('What is the IMRaD format?', 'Introduction · Methods · Results and Discussion. Most journals expect this traditional format.', 0),
  ('What does a title reveal, and the 3 basic tips for writing one?', 'It reveals the topic of the study.\nI. Simple, attractive and brief (about 10–12 words).\nII. Appropriate, descriptive words (the manuscript\'s key words; defines the nature of the study).\nIII. No abbreviations or jargon.\nTip: write down the hypothesis first, then build the title from it.', 0),
  ('Which title is better, and why?\nA) "Imipenem has an effect of inhibiting cell wall synthesis in gram-positive and gram-negative bacteria"\nB) "Imipenem inhibits cell wall synthesis in gram-positive and gram-negative bacteria"', 'B: simple and brief (tip I).', 0),
  ('Which title is better, and why?\nA) "Psychosocial effects of trilafon on schizophrenia patients: a multicenter randomized controlled trial"\nB) "Effects of trilafon on schizophrenia patients: study of a multicenter mixed group"', 'A: descriptive key words that define the nature of the study (tip II).', 0),
  ('Which title is better, and why?\nA) "HAART is more functional on different stages of HIV life-cycle"\nB) "Highly active antiretroviral therapy is more functional on different stages of HIV life-cycle"', 'B: no abbreviations or jargon (tip III).', 0),
  ('What does the abstract do, and why does it matter so much?', 'Briefly explains what the researchers did and concluded; shows whether the results are useful for your project.\nIt is the first, and maybe the ONLY, part readers see in electronic searches; a poor abstract can get the paper rejected at the outset.', 0),
  ('A structured scientific abstract has which 4 parts, in order?', 'Background · Methods · Results · Conclusions (with or without subheadings).', 0),
  ('Steps for writing an abstract?', '1) Write it AFTER the paper is finished.\n2) Take the main objectives/hypotheses and conclusions from the Introduction and Conclusion.\n3) Take key sentences from the Methods.\n4) Take the major results from the Results.\n5) Arrange them in one paragraph: Background → Methods → Results → Conclusions.\n6) Remove what doesn\'t belong.\n7) Check the journal\'s guidelines (word limit, type, subheadings, keywords).', 0),
  ('What must an abstract NOT contain?', 'New information not in the paper · undefined abbreviations or group names · a discussion of previous literature or reference citations · unnecessary details about the methods.', 0),
  ('What does the introduction contain?', 'Background of the problem · summary of existing research (literature review) · research questions, objectives and maybe hypotheses · the key ideas (concepts).\nReferences: some older ones are OK, but most should be RECENT.', 0),
  ('What is a hypothesis?', 'A statement of the potential relationship between two or more variables related to the main research theme.', 0),
  ('The 5 questions to check in an introduction?', 'i. What is the main problem?\nii. What is the research purpose?\niii. What are the key concepts?\niv. Are most references recent?\nv. Are papers by experts cited as sources?', 0),
  ('Materials and methods: what does it describe, and what is the key requirement?', 'The techniques and materials used.\nThe study must be REPLICABLE: another researcher can repeat it and get the same results. So state where materials/samples came from, make and model of equipment, quantities and duration, and data collection.', 0),
  ('The 3 research approaches in the methods section?', 'Qualitative: comprehensive approach based on observation.\nQuantitative: objective approach based on numbers.\nMixed methods: a combination of both; more practical.', 0),
)
S('SR134', R2,
  ('The 5 unethical practices in research?', 'A) Data falsification\nB) Data fabrication\nC) Unintentional plagiarism\nD) Intentional plagiarism\nE) Conflict of interest\n(All research needs ethical review and approval.)', 0),
  ('Data falsification vs data fabrication?', 'Falsification: CHANGING the results obtained from experiments so the research question is answered favourably.\nFabrication: MAKING UP data with no basis or facts, without doing the experiments.', 0),
  ('Unintentional vs intentional plagiarism?', 'Unintentional: referencing previous work so heavily (often in the introduction) that you end up using too much of the original text.\nIntentional (more serious): presenting results or ideas from other published articles as your own instead of citing the real authors.', 0),
  ('Conflict of interest: the lecture\'s example, and what should the team do?', 'A drug company funds a study of its own drug and pushes the team not to report the negative outcomes.\nThe team should NOT accept: negative results must not be suppressed.', 0),
  ('Key ethics issues in medical/clinical research?', 'Respect human dignity · obtain informed consent · no coercion (voluntary participation) · privacy and confidentiality of participants · equal treatment of participants.', 0),
)

# ---------------- write the journal lines ----------------
now = int(time.time() * 1000)
lines, counts = [], {}
for code, items in SETS.items():
    assert len(items) == 20, (code, len(items))
    for i, ((ch, x), (f, b, slide)) in enumerate(items, 1):
        nid = f"d2{code.lower()}_{i:02d}"
        tag = ch.split(' · ')[0]
        note = {"u": now, "type": "basic", "f": f, "b": b,
                "x": x + (f", slide {slide}" if slide else ""), "code": code, "wk": None,
                "tags": ["Up to Dec 2", tag], "ch": ch,
                "src": {"k": "slide", "id": "", "p": slide or None}, "status": "active", "ca": now + i}
        card = {"u": now, "n": nid, "o": 0, "st": 0, "due": now, "s": 0, "d": 0, "reps": 0, "lapses": 0, "last": None, "sd": 0}
        lines.append(json.dumps({"k": "n", "id": nid, "v": note}, ensure_ascii=False))
        lines.append(json.dumps({"k": "c", "id": nid + ".0", "v": card}, ensure_ascii=False))
    counts[code] = len(items)
open(sys.argv[1], 'w', encoding='utf-8').write('\n'.join(lines) + '\n')
print(counts, len(lines), 'lines')
