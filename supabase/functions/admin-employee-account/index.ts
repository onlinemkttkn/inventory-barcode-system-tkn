import { createClient } from 'npm:@supabase/supabase-js@2.120.0';
import { createEmployeeHandler } from './handler.mjs';

// Gateway JWT checks are disabled for asymmetric Auth tokens. Every action verifies
// the token with Auth, then checks the actor's live database permissions.
Deno.serve(createEmployeeHandler({createClient,env:(name:string)=>Deno.env.get(name)}));
