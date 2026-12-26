# Wave
modulated delay

A wave comes and goes, always alike and never identical. The Wave moves the sound back and forth by very little, and out of this small movement come very different effects: the whoosh of a passing plane, a sound that quivers, a metallic echo that rises and falls.

## How it works

The sound is delayed by a very short time, less than a thirtieth of a second, which a slow oscillation inside keeps stretching and shrinking. Mixed with the direct sound, the delay cancels some frequencies and reinforces others, and as the time moves those frequencies slide up and down: that is the flanger effect, like a jet flying by. With Feedback part of the output goes back in and the effect gets deeper and more resonant. If you listen to the delayed sound alone, the movement of the delay becomes a wavering pitch: a vibrato. The Wave has one input and two outputs: the right side oscillates a quarter of a cycle after the left, and you hear the movement turn in space.

## Controls

- **Time**: the starting delay, in thousandths of a second. Below 5 ms it is a flanger, around 10 to 20 ms a chorus or a double.
- **Rate**: how fast the delay stretches and shrinks, in hertz.
- **Depth**: how far the delay moves. At maximum it goes from a tenth of Time to almost twice as much.
- **Feedback**: how much output goes back into the delay. Positive, the sound resonates on certain notes; negative, on others, and it turns hollower; at the center nothing goes back in.
- **Mix**: how much delayed sound against the direct one. Halfway the flanger is strongest; at one only the delay is left, and without Feedback it becomes a vibrato.

## Jacks

- **In** (input): the sound to set in motion.
- **Left**: the left side, to the Left input of the [Speaker](output).
- **Right**: the right side, a quarter of a cycle later.

## Try this

- A [Crystal](osc) rich in harmonics, Time 2 ms, Rate 0.1 and Feedback 0.8: the jet passing by, slow and dramatic.
- Mix at 1, Feedback at 0, Time 5 ms, Rate 5 Hz and Depth 0.3: a singer's vibrato, on a held note of the [Keyboard](keyboard).
- Feedback at -0.7 on a run of short notes from the [Music Box](sequencer): the sound turns hollow, as if spoken into a tube.
