require("dotenv").config({ path: ".env.txt" });
const { 
    Client, GatewayIntentBits, REST, Routes, SlashCommandBuilder, EmbedBuilder, 
    ChannelType, ActionRowBuilder, StringSelectMenuBuilder, ComponentType, ButtonBuilder, ButtonStyle, ModalBuilder, TextInputBuilder, TextInputStyle, Colors, MessageFlags, PermissionsBitField 
} = require("discord.js");

const client = new Client({
    intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers, GatewayIntentBits.GuildMessages]
});

const CELL_MAP = {
    'media': { role: '🎨 Média', responsable: '🎨 Responsable Média' },
    'sponsoring': { role: '🤝 Sponsoring', responsable: '🤝 Responsable Sponsoring' },
    'planification': { role: '📅 Planification', responsable: '📅 Responsable Planification' },
    'logistique': { role: '📦 Logistique', responsable: '📦 Responsable Logistique' }
};

const VERIFICATION_CATEGORY_ID = '1529490490293096658';
const VERIFICATION_CHANNEL_ID = '1529490650964430989';

client.once("clientReady", async () => {
    console.log(`Logged in as ${client.user.tag}`);
    const commands = [
        new SlashCommandBuilder().setName("post-verification-poll").setDescription("Post verification poll (Admin only)")
    ];
    const rest = new REST({ version: "10" }).setToken(process.env.DISCORD_TOKEN);
    await rest.put(Routes.applicationCommands(client.user.id), { body: commands });
    
    // Post instructions in the verification channel if not already there
    try {
        const channel = await client.channels.fetch(VERIFICATION_CHANNEL_ID);
        if (channel && channel.isTextBased()) {
            // Check if the bot has permission to view and read message history
            const me = channel.guild.members.me;
            if (channel.permissionsFor(me).has([PermissionsBitField.Flags.ViewChannel, PermissionsBitField.Flags.ReadMessageHistory])) {
                const messages = await channel.messages.fetch({ limit: 1 });
                if (messages.size === 0) {
                    const menu = new ActionRowBuilder().addComponents(
                        new StringSelectMenuBuilder().setCustomId('verif_poll').setPlaceholder('Choisissez votre cellule')
                            .addOptions([
                                { label: 'Média', value: 'media' },
                                { label: 'Sponsoring', value: 'sponsoring' },
                                { label: 'Planification', value: 'planification' },
                                { label: 'Logistique', value: 'logistique' }
                            ])
                    );
                    await channel.send({ content: 'Bienvenue ! Pour être vérifié, veuillez sélectionner votre cellule ci-dessous.', components: [menu] });
                }
            } else {
                console.warn("Bot lacks permissions to view/read verification channel. Skipping auto-poll initialization.");
            }
        }
    } catch (e) {
        console.error("Could not initialize verification channel:", e.message);
    }
    console.log("Commands registered.");
});

async function logToChannel(guild, message) {
    const channel = guild.channels.cache.find(c => c.name === "📜・logs");
    if (channel) await channel.send(message);
    console.log(message);
}

client.on("guildMemberAdd", async member => {
    const role = member.guild.roles.cache.find(r => r.name === "⏳ Pending Verification");
    if (role) await member.roles.add(role);
    await logToChannel(member.guild, `📥 Member joined: ${member.user.tag}`);
});

client.on("interactionCreate", async interaction => {
    if (interaction.isChatInputCommand() && interaction.commandName === "post-verification-poll") {
        if (!interaction.member.roles.cache.some(r => r.name === "👑 Admin")) return interaction.reply({content: "Unauthorized.", flags: MessageFlags.Ephemeral});
        const menu = new ActionRowBuilder().addComponents(
            new StringSelectMenuBuilder().setCustomId('verif_poll').setPlaceholder('Choisissez votre cellule')
                .addOptions([
                    { label: 'Média', value: 'media' },
                    { label: 'Sponsoring', value: 'sponsoring' },
                    { label: 'Planification', value: 'planification' },
                    { label: 'Logistique', value: 'logistique' }
                ])
        );
        await interaction.reply({ content: 'Sélectionnez votre cellule pour démarrer la vérification :', components: [menu] });
    }

    // When StringSelectMenu is chosen
    if (interaction.isStringSelectMenu() && interaction.customId === 'verif_poll') {
        const cellKey = interaction.values[0];
        
        // Modal for Full Name
        const modal = new ModalBuilder().setCustomId(`name_modal_${cellKey}`).setTitle('Vérification - Nom');
        modal.addComponents(
            new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('name').setLabel('Votre Nom Complet').setStyle(TextInputStyle.Short).setRequired(true))
        );
        await interaction.showModal(modal);
    }

    if (interaction.isModalSubmit() && interaction.customId.startsWith('name_modal_')) {
        const cellKey = interaction.customId.split('_')[2];
        const name = interaction.fields.getTextInputValue('name');
        const cell = CELL_MAP[cellKey];

        const embed = new EmbedBuilder().setTitle("Nouvelle Demande de Vérification")
            .addFields(
                { name: "Utilisateur", value: `${interaction.user}` },
                { name: "Nom Complet", value: name },
                { name: "Cellule", value: cell.role }
            );
        
        const row = new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId(`approve_${cellKey}_${interaction.user.id}_${name}`).setLabel('✅ Accepter').setStyle(ButtonStyle.Success),
            new ButtonBuilder().setCustomId(`reject_${cellKey}_${interaction.user.id}`).setLabel('❌ Refuser').setStyle(ButtonStyle.Danger)
        );

        // Send to Bureau channel
        const targetChannel = interaction.guild.channels.cache.find(c => c.name === "📝・accept-verification");
        if (targetChannel) {
            await targetChannel.send({ embeds: [embed], components: [row] });
            await interaction.reply({ content: "Votre demande a été envoyée au Bureau.", flags: MessageFlags.Ephemeral });
        }
    }

    // Approve/Reject Button logic
    if (interaction.isButton() && (interaction.customId.startsWith('approve_') || interaction.customId.startsWith('reject_'))) {
        const [action, cellKey, userId, name] = interaction.customId.split('_');
        const cell = CELL_MAP[cellKey];
        const member = await interaction.guild.members.fetch(userId);
        
        if (!interaction.member.roles.cache.some(r => r.name === "👑 Admin" || r.name === "🎯 Bureau")) {
            return interaction.reply({ content: "❌ Seul le Bureau/Admin peut valider.", flags: MessageFlags.Ephemeral });
        }

        if (action === 'approve') {
            const roleToAdd = interaction.guild.roles.cache.find(r => r.name === cell.role);
            if (roleToAdd) {
                await member.roles.add(roleToAdd);
            } else {
                console.error(`Could not find role to add: ${cell.role}`);
            }

            const pendingRole = interaction.guild.roles.cache.find(r => r.name === "⏳ Pending Verification");
            if (pendingRole) {
                await member.roles.remove(pendingRole);
            } else {
                console.error("Could not find role to remove: ⏳ Pending Verification");
            }
            
            // Welcome message sent ONLY after approval
            const welcome = interaction.guild.channels.cache.find(c => c.name === "📌・welcome");
            if (welcome) {
                const embed = new EmbedBuilder().setTitle("🎉 Bienvenue au Comité d'Intégration ENSAM Meknès").setColor(Colors.Blue)
                    .setDescription(`Bienvenue ${member} !\n\nNous sommes ravis de t'accueillir sur le serveur officiel du Comité d'Intégration.\n\nMerci de respecter l'organisation du serveur.`);
                await welcome.send({ embeds: [embed] });
            }
            
            await logToChannel(interaction.guild, `✅ ${member.displayName} (Nom: ${name || 'N/A'}) a été ajouté à ${cell.role} par ${interaction.member.displayName}.`);
            await interaction.update({ content: `✅ Approuvé : ${member.displayName}`, embeds: [], components: [] });
        } else {
            await logToChannel(interaction.guild, `❌ ${member.displayName} a été refusé par ${interaction.member.displayName}.`);
            await member.kick("Vérification refusée.");
            await interaction.update({ content: `❌ Refusé : ${member.displayName}`, embeds: [], components: [] });
        }
    }
});
client.login(process.env.DISCORD_TOKEN);
