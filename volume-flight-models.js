import { drawAirplane } from './volume-airplane.js?v=flight-course-2';
import { drawSkyHero } from './volume-sky-hero.js?v=flight-course-2';
import { drawBird } from './volume-bird.js?v=flight-course-2';
import { drawSleigh } from './volume-sleigh.js?v=flight-12-1';
import { drawWitch, drawCarpet, drawFairy } from './volume-riders.js?v=flight-12-1';
import { drawPegasus } from './volume-pegasus.js?v=flight-12-1';
import { drawSaucer } from './volume-saucer.js?v=flight-12-2';
import { drawPaperPlane, drawHangGlider } from './volume-gliders.js?v=flight-12-1';
import { drawBeetle } from './volume-beetle.js?v=flight-12-2';

// Seconds from contact to rest and from rest to full flight. The flight
// controller supplies the same normalised time to every animated part.
const defaultFlightTiming={land:1.55,launch:1.42};
export const flightModels={
  eagle:       {draw:drawBird,       ...defaultFlightTiming},
  airplane:    {draw:drawAirplane,   land:1.35,launch:1.5},
  hero:        {draw:drawSkyHero,    land:1.05,launch:1.15},
  sleigh:      {draw:drawSleigh,     land:1.4, launch:1.4},
  fairy:       {draw:drawFairy,      land:1.1, launch:1.15},
  pegasus:     {draw:drawPegasus,    land:1.5, launch:1.4},
  witch:       {draw:drawWitch,      land:1.15,launch:1.2},
  carpet:      {draw:drawCarpet,     land:1.35,launch:1.25},
  ufo:         {draw:drawSaucer,     land:1.1, launch:1.3},
  paper:       {draw:drawPaperPlane, land:.92, launch:1.03},
  hangglider:  {draw:drawHangGlider, land:1.5, launch:1.5},
  beetle:      {draw:drawBeetle,     land:1.25,launch:1.15},
  none:        {draw:null,           ...defaultFlightTiming},
};
