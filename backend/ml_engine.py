from sentence_transformers import SentenceTransformer, util
import numpy as np

# Load once (fast after first time)
model = SentenceTransformer('all-MiniLM-L6-v2')


def evaluate_news(user_text, evidence_texts):
    if not evidence_texts:
        return 3.0

    # Reduce length (BERT limit)
    user_text = user_text[:1500]

    evidence_chunks = []
    for txt in evidence_texts:
        evidence_chunks.append(txt[:1500])

    # Encode embeddings
    user_vec = model.encode(user_text, convert_to_tensor=True)
    evidence_vecs = model.encode(evidence_chunks, convert_to_tensor=True)

    # Cosine similarity with each evidence
    scores = util.cos_sim(user_vec, evidence_vecs)[0]

    similarities = scores.cpu().numpy()

    # Use MAX similarity (not average)
    best_match = float(np.max(similarities))

    # Confidence scaling
    final_score = best_match * 10

    # Boost if multiple strong matches
    strong_matches = np.sum(similarities > 0.55)
    final_score += strong_matches * 0.8

    # Clamp
    final_score = max(1, min(10, final_score))

    return round(final_score, 2)
