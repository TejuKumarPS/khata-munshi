"""
The same six replies in Kajal's generative and neural voices, as mp3 files in this folder, to pick by ear.

  python eval/voice_samples/make.py

Needs AWS credentials that may call polly:SynthesizeSpeech (CloudShell has them). About 700 letters in all.
"""

import os

import boto3

HERE = os.path.dirname(os.path.abspath(__file__))
REPLIES = {
    "hindi_1": ("hi-IN", "अच्छा जी, प्रिया ने पूरे 180 रुपये दे दिए। सेव कर दूँ?"),
    "hindi_2": ("hi-IN", "Ramesh ko 950 dene the, 1000 diye. 50 wapas diye?"),
    "hindi_3": ("hi-IN", "हो गया। रमेश का हिसाब साफ है।"),
    "english_1": ("en-IN", "Got it, Imran took Lays for 50 rupees. Shall I save it?"),
    "english_2": ("en-IN", "How much did Kiran take?"),
    "english_3": ("en-IN", "Done. Sunita owes 360 rupees now."),
}

for engine, region in (("generative", "eu-central-1"), ("neural", "ap-south-1")):
    polly = boto3.client("polly", region_name=region)
    for name, (lang, text) in REPLIES.items():
        try:
            audio = polly.synthesize_speech(
                Engine=engine, VoiceId="Kajal", LanguageCode=lang, OutputFormat="mp3", Text=text)["AudioStream"].read()
        except Exception as e:  # one refused voice should not stop the others
            print(f"{name} {engine}: {e}")
            continue
        with open(os.path.join(HERE, f"{name}_{engine}.mp3"), "wb") as f:
            f.write(audio)
        print(f"{name}_{engine}.mp3")
